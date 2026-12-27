//! Uploads files picked or dropped by the user. Files for encrypted channels are encrypted on
//! this device with their own key before anything is sent.

use crate::crypto;
use crate::files::commands::{channel_key, save_new_item};
use crate::files::storage::{setup_channel, with_channel_peer};
use crate::files::transfer::{Progress, Transfer, TransferEvent, TransferState};
use crate::types::{FileItem, InnerMeta, TelegramService, TelegramState};
use grammers_client::media::Uploaded;
use grammers_client::message::InputMessage;
use std::io;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::{Mutex, PoisonError};
use std::task::{ready, Context, Poll};
use tauri::ipc::Channel;
use tauri::{State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tokio::io::{AsyncRead, AsyncReadExt, ReadBuf};
use tokio::sync::{oneshot, Notify};
use uuid::Uuid;

/// Telegram accepts 4000 parts of 512 KB per file.
/// shortcut: Premium accounts may send 8000 parts, raise this when Dacin reads the account type.
const MAX_UPLOAD_SIZE: u64 = 4000 * 512 * 1024;

/// Where an upload goes. `key` is the channel's metadata key when the channel is encrypted.
pub(crate) struct UploadTarget {
    pub channel_id: i64,
    pub access_hash: i64,
    pub parent_id: String,
    pub key: Option<[u8; 32]>,
}

/// The files last dropped onto the window from the computer, as the window reported them. Drops
/// upload only these, so the page can never name a file to upload by itself.
#[derive(Default)]
pub(crate) struct DroppedFiles(Mutex<Vec<PathBuf>>);

impl DroppedFiles {
    pub fn set(&self, paths: Vec<PathBuf>) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = paths;
    }

    /// Hands the dropped files out once.
    fn take(&self) -> Vec<PathBuf> {
        std::mem::take(&mut self.0.lock().unwrap_or_else(PoisonError::into_inner))
    }
}

/// The dropped files to upload, in order, and how many other dropped things (folders) are skipped.
fn split_dropped(paths: Vec<PathBuf>) -> (Vec<PathBuf>, usize) {
    let (files, skipped): (Vec<_>, Vec<_>) = paths.into_iter().partition(|path| path.is_file());
    (files, skipped.len())
}

/// Counts the bytes read through it.
struct Counted<R, F> {
    inner: R,
    progress: Progress<F>,
}

impl<R: AsyncRead + Unpin, F: FnMut(u8) + Unpin> AsyncRead for Counted<R, F> {
    fn poll_read(
        self: Pin<&mut Self>,
        context: &mut Context<'_>,
        buffer: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        let this = self.get_mut();
        let before = buffer.filled().len();
        ready!(Pin::new(&mut this.inner).poll_read(context, buffer))?;
        this.progress.add(buffer.filled().len() - before);
        Poll::Ready(Ok(()))
    }
}

fn check_size(size: u64) -> Result<(), String> {
    if size == 0 {
        return Err("This file is empty, and Telegram doesn't accept empty files.".to_string());
    }
    if size > MAX_UPLOAD_SIZE {
        return Err("This file is too large. Telegram accepts files up to 2000 MB.".to_string());
    }
    Ok(())
}

/// Sends the file's bytes to Telegram, encrypted when there is a `file_key`.
async fn send_contents(
    client: &grammers_client::Client,
    path: &Path,
    name: &str,
    size: u64,
    file_key: Option<&[u8; 32]>,
    report: impl FnMut(u8) + Unpin,
) -> io::Result<Uploaded> {
    let file = tokio::fs::File::open(path).await?.take(size);
    let (uploaded, sent, total) = match file_key {
        None => {
            let mut reader = Counted {
                inner: file,
                progress: Progress::new(size, report),
            };
            let uploaded = client
                .upload_stream(&mut reader, size as usize, name.to_string())
                .await?;
            (uploaded, reader.progress.done, size)
        }
        Some(key) => {
            let total = crypto::encrypted_file_size(size);
            let (encrypted, output) = tokio::io::duplex(256 * 1024);
            let mut reader = Counted {
                inner: encrypted,
                progress: Progress::new(total, report),
            };
            // The real name stays in the encrypted metadata.
            let hidden_name = format!("{}.bin", Uuid::new_v4());
            let ((), uploaded) = tokio::try_join!(
                crypto::encrypt_file(key, size, file, output),
                client.upload_stream(&mut reader, total as usize, hidden_name)
            )?;
            (uploaded, reader.progress.done, total)
        }
    };
    if sent != total {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    Ok(uploaded)
}

/// Uploads one file. Returns `None` when `cancel` fires before its contents are sent.
pub(crate) async fn upload_file(
    service: &TelegramService,
    target: &UploadTarget,
    path: &Path,
    name: &str,
    size: u64,
    cancel: &Notify,
    report: impl FnMut(u8) + Unpin,
) -> Result<Option<FileItem>, String> {
    let file_key = target
        .key
        .map(|_| crypto::generate_file_key())
        .transpose()?;
    check_size(file_key.map_or(size, |_| crypto::encrypted_file_size(size)))?;

    let client = &service.client;
    let uploaded = tokio::select! {
        biased;
        () = cancel.notified() => return Ok(None),
        sent = send_contents(client, path, name, size, file_key.as_ref(), report) => {
            sent.map_err(|error| match error.kind() {
                io::ErrorKind::UnexpectedEof => {
                    "The file changed while it was uploading. Try again.".to_string()
                }
                _ => format!("Could not upload the file: {error}"),
            })?
        }
    };

    let mime_type = mime_guess::from_path(name)
        .first_or_octet_stream()
        .to_string();
    let message_type = match file_key {
        Some(_) => "application/octet-stream",
        None => &mime_type,
    };
    let message = InputMessage::new().mime_type(message_type).file(uploaded);
    let (peer, document_id) =
        with_channel_peer(client, target.channel_id, target.access_hash, |peer| {
            let message = message.clone();
            async move {
                let document = client
                    .send_message(peer, message)
                    .await
                    .map_err(|error| format!("Could not save the file: {error}"))?;
                Ok((peer, document.id()))
            }
        })
        .await?;

    let now = crate::util::now_rfc3339();
    let wrapped_key = match (&target.key, &file_key) {
        (Some(key), Some(file_key)) => Some(crypto::encrypt_b64(key, file_key)?),
        _ => None,
    };
    let meta = InnerMeta {
        id: Uuid::new_v4().to_string(),
        n: name.to_string(),
        t: "file".to_string(),
        m: mime_type,
        s: size,
        p: target.parent_id.clone(),
        d: Some(document_id),
        k: wrapped_key,
        c: now.clone(),
        u: now,
    };
    let saved = save_new_item(
        service,
        target.channel_id,
        target.access_hash,
        target.key.as_ref(),
        meta,
    )
    .await;
    if saved.is_err() {
        // Without its metadata the file would stay in the channel unseen.
        if let Err(error) = client.delete_messages(peer, &[document_id]).await {
            eprintln!("[upload] could not remove an unfinished upload: {error}");
        }
    }
    saved.map(Some)
}

async fn pick_files(window: &WebviewWindow) -> Result<Vec<PathBuf>, String> {
    let (sender, picked) = oneshot::channel();
    window
        .dialog()
        .file()
        .set_parent(window)
        .pick_files(move |files| {
            let _ = sender.send(files);
        });
    picked
        .await
        .map_err(|_| "The file picker closed unexpectedly".to_string())?
        .unwrap_or_default()
        .into_iter()
        .map(|file| file.into_path().map_err(|error| error.to_string()))
        .collect()
}

async fn upload_target(
    service: &TelegramService,
    channel_id: i64,
    access_hash: i64,
    parent_id: String,
    encrypted: bool,
) -> Result<UploadTarget, String> {
    setup_channel(service, channel_id, access_hash, encrypted).await?;
    Ok(UploadTarget {
        channel_id,
        access_hash,
        parent_id,
        key: channel_key(service, channel_id, encrypted).await?,
    })
}

type Queued = (PathBuf, String, u64, Transfer);

/// Reports each file as waiting, in this order.
async fn queue_uploads(
    service: &TelegramService,
    paths: Vec<PathBuf>,
    on_event: &Channel<TransferEvent>,
) -> Vec<Queued> {
    let mut queue = Vec::new();
    for path in paths {
        let name = path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        let size = tokio::fs::metadata(&path)
            .await
            .map_or(0, |metadata| metadata.len());
        let transfer = Transfer::queue(service, &name, size, Some(&path), on_event);
        queue.push((path, name, size, transfer));
    }
    queue
}

/// Uploads the queued files one after another, reporting each change of state.
async fn run_uploads(service: &TelegramService, target: &UploadTarget, queue: Vec<Queued>) {
    for (path, name, size, transfer) in queue {
        let result = upload_file(
            service,
            target,
            &path,
            &name,
            size,
            &transfer.cancel,
            |percent| transfer.report(percent),
        )
        .await;
        let state = match result {
            Ok(Some(item)) => {
                service.thumbnail_sources.add_uploaded(&item, path);
                TransferState::Done { item: Some(item) }
            }
            Ok(None) => TransferState::Cancelled,
            Err(error) => TransferState::Failed { error },
        };
        transfer.finish(service, state);
    }
}

/// Lets the user pick files and uploads them one after another, reporting each change of state.
#[tauri::command]
pub(crate) async fn upload_files(
    channel_id: i64,
    access_hash: i64,
    parent_id: String,
    encrypted: bool,
    on_event: Channel<TransferEvent>,
    window: WebviewWindow,
    state: State<'_, TelegramState>,
) -> Result<(), String> {
    let service = state.service().await?;
    let target = upload_target(&service, channel_id, access_hash, parent_id, encrypted).await?;
    let queue = queue_uploads(&service, pick_files(&window).await?, &on_event).await;
    run_uploads(&service, &target, queue).await;
    Ok(())
}

/// Uploads the files just dropped onto the window, like `upload_files`. Returns how many dropped
/// things were skipped for not being files (folders) once all are waiting, so the page can say so
/// at once; the uploads go on after that.
#[tauri::command]
pub(crate) async fn upload_dropped(
    channel_id: i64,
    access_hash: i64,
    parent_id: String,
    encrypted: bool,
    on_event: Channel<TransferEvent>,
    dropped: State<'_, DroppedFiles>,
    state: State<'_, TelegramState>,
) -> Result<usize, String> {
    let (files, skipped) = split_dropped(dropped.take());
    let service = state.service().await?;
    let target = upload_target(&service, channel_id, access_hash, parent_id, encrypted).await?;
    let queue = queue_uploads(&service, files, &on_event).await;
    tauri::async_runtime::spawn(async move { run_uploads(&service, &target, queue).await });
    Ok(skipped)
}

/// Forgets the files just dropped, for a drop the page doesn't upload, so nothing can later.
#[tauri::command]
pub(crate) fn forget_dropped(dropped: State<'_, DroppedFiles>) {
    dropped.take();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_and_oversized_files_are_refused() {
        assert!(check_size(0).unwrap_err().contains("empty"));
        assert!(check_size(1).is_ok());
        assert!(check_size(MAX_UPLOAD_SIZE).is_ok());
        assert!(check_size(MAX_UPLOAD_SIZE + 1)
            .unwrap_err()
            .contains("too large"));
    }

    #[test]
    fn only_dropped_files_are_uploaded_and_the_rest_counted() {
        let dir = std::env::temp_dir().join(format!("dacin-test-drop-{}", Uuid::new_v4()));
        std::fs::create_dir_all(dir.join("folder")).unwrap();
        std::fs::write(dir.join("a.txt"), "a").unwrap();
        std::fs::write(dir.join("b.txt"), "b").unwrap();
        let (files, skipped) = split_dropped(vec![
            dir.join("b.txt"),
            dir.join("folder"),
            dir.join("a.txt"),
            dir.join("gone.txt"),
        ]);
        assert_eq!(files, [dir.join("b.txt"), dir.join("a.txt")]);
        assert_eq!(skipped, 2);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn dropped_files_are_handed_out_once() {
        let dropped = DroppedFiles::default();
        dropped.set(vec![PathBuf::from("/a.txt")]);
        assert_eq!(dropped.take(), [PathBuf::from("/a.txt")]);
        assert!(dropped.take().is_empty());
    }
}
