//! Downloads files to a place the user picks, or opens them in their default app. Contents are
//! decrypted on this device, and a file appears only after all of it arrived intact.

use crate::crypto;
use crate::files::cache;
use crate::files::commands::{channel_key, find_message};
use crate::files::storage::{setup_channel, with_channel_peer};
use crate::files::thumbnail::thumbnail_path;
use crate::files::transfer::{Progress, Transfer, TransferEvent, TransferState};
use crate::types::{FileItem, TelegramService, TelegramState};
use crate::util;
use futures_util::{stream, StreamExt};
use grammers_client::media::Media;
use std::future::Future;
use std::io;
use std::path::{Path, PathBuf};
use tauri::ipc::Channel;
use tauri::{State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tokio::io::{AsyncWrite, AsyncWriteExt};
use tokio::sync::{oneshot, Notify};
use uuid::Uuid;

/// The largest piece of a file Telegram sends at once, and what grammers asks for.
const PIECE_SIZE: u64 = 512 * 1024;
/// Pieces on their way at the same time, as many as grammers uses for uploads.
const PIECES_AT_ONCE: usize = 4;

/// An unfinished download. The file is deleted unless `keep_as` moved it away.
pub(crate) struct PartFile(pub PathBuf);

impl PartFile {
    /// The file keeps the extension of `name`, which tells the window what an SVG is.
    fn new(cache_dir: &Path, name: &str) -> Result<Self, String> {
        let dir = cache_dir.join(util::PARTS_DIR);
        std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
        let name = safe_file_name(name);
        let extension = Path::new(&name)
            .extension()
            .filter(|extension| extension.len() <= 16)
            .unwrap_or_default();
        Ok(Self(
            dir.join(Uuid::new_v4().to_string())
                .with_extension(extension),
        ))
    }

    /// Makes this the only copy in its folder. It is read-only, because Dacin would not upload
    /// changes made to it.
    fn keep_as(self, path: &Path) -> Result<(), String> {
        let keep = || {
            let folder = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
            util::remove_dir(folder).map_err(io::Error::other)?;
            std::fs::create_dir_all(folder)?;
            let mut permissions = std::fs::metadata(&self.0)?.permissions();
            permissions.set_readonly(true);
            std::fs::set_permissions(&self.0, permissions)?;
            std::fs::rename(&self.0, path)
        };
        keep().map_err(|error: io::Error| format!("Could not keep the file: {error}"))
    }
}

impl Drop for PartFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// Item names come from channel messages and may hold anything, also "/" or "..".
fn safe_file_name(name: &str) -> String {
    let name: String = name
        .chars()
        .map(|character| match character {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            character if character.is_control() => '_',
            character => character,
        })
        .collect();
    match name.trim() {
        "" | "." | ".." => "file".to_string(),
        name => name.to_string(),
    }
}

/// Where a file is kept once it has been opened, in a folder of its own.
pub(super) fn opened_file(item: &FileItem) -> Result<PathBuf, String> {
    let document_id = item.document_message_id.ok_or("This item has no file.")?;
    Ok(util::file_cache_dir()?
        .join(item.channel_id.to_string())
        .join(document_id.to_string())
        .join(safe_file_name(&item.name)))
}

fn remove_local_copies(
    cache_dir: &Path,
    channel_id: i64,
    document_id: Option<i32>,
) -> Result<(), String> {
    let Some(document_id) = document_id else {
        return util::remove_dir(&cache_dir.join(channel_id.to_string()));
    };
    util::remove_dir(
        &cache_dir
            .join(channel_id.to_string())
            .join(document_id.to_string()),
    )?;
    match std::fs::remove_file(thumbnail_path(cache_dir, channel_id, document_id)) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error.to_string()),
        _ => Ok(()),
    }
}

/// Deletes the opened copy and the thumbnail of one file, or of every file in the channel.
pub(crate) fn forget_local_copies(channel_id: i64, document_id: Option<i32>) {
    let removed = util::file_cache_dir()
        .and_then(|cache_dir| remove_local_copies(&cache_dir, channel_id, document_id));
    if let Err(error) = removed {
        eprintln!("[cache] could not remove local copies: {error}");
    }
}

/// Copies only the contents, so a copy of a read-only file can be edited.
fn save_copy(source: &Path, destination: &Path) -> Result<(), String> {
    let copy = || {
        io::copy(
            &mut std::fs::File::open(source)?,
            &mut std::fs::File::create(destination)?,
        )
    };
    copy().map(|_| ()).map_err(|error| {
        let _ = std::fs::remove_file(destination);
        format!("Could not save the file: {error}")
    })
}

/// Writes a file's pieces in order while the next ones are already on their way.
async fn copy_pieces<F: Future<Output = io::Result<Vec<u8>>>>(
    total: u64,
    fetch: impl Fn(i32) -> F,
    mut writer: impl AsyncWrite + Unpin,
    report: impl FnMut(u8),
) -> io::Result<()> {
    let mut progress = Progress::new(total, report);
    progress.add(0);
    let count = total.div_ceil(PIECE_SIZE) as i32;
    let mut pieces = stream::iter(0..count).map(fetch).buffered(PIECES_AT_ONCE);
    while let Some(bytes) = pieces.next().await.transpose()? {
        writer.write_all(&bytes).await?;
        progress.add(bytes.len());
    }
    writer.shutdown().await?;
    if progress.done != total {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    Ok(())
}

async fn copy_media(
    client: &grammers_client::Client,
    media: &Media,
    total: u64,
    writer: impl AsyncWrite + Unpin,
    report: impl FnMut(u8),
) -> io::Result<()> {
    if media.size().is_some_and(|size| size as u64 != total) {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    let fetch = |index| async move {
        let mut piece = client.iter_download(media).skip_chunks(index);
        let bytes = piece.next().await.map_err(io::Error::other)?;
        Ok(bytes.unwrap_or_default())
    };
    copy_pieces(total, fetch, writer, report).await
}

/// Downloads a file's contents, decrypted. Returns `None` when `cancel` fires first.
pub(crate) async fn fetch_file(
    service: &TelegramService,
    item: &FileItem,
    access_hash: i64,
    cancel: &Notify,
    report: impl FnMut(u8),
) -> Result<Option<PartFile>, String> {
    let file_key: Option<[u8; 32]> = match &item.encrypted_file_key {
        Some(wrapped) => {
            setup_channel(service, item.channel_id, access_hash, true).await?;
            let key = channel_key(service, item.channel_id, true)
                .await?
                .ok_or("This channel's key is missing.")?;
            let file_key = crypto::decrypt_b64(&key, wrapped)?;
            Some(
                file_key
                    .try_into()
                    .map_err(|_| "This file's key is damaged.")?,
            )
        }
        None => None,
    };

    let document_id = item.document_message_id.ok_or("This item has no file.")?;
    let client = &service.client;
    let media = with_channel_peer(client, item.channel_id, access_hash, |peer| {
        find_message(client, peer, document_id)
    })
    .await?
    .ok_or("This file was deleted on another device.")?
    .media()
    .ok_or("This file's contents are missing on Telegram.")?;

    let part = PartFile::new(&util::file_cache_dir()?, &item.name)?;
    let receive = async {
        let output = tokio::fs::File::create(&part.0).await?;
        match &file_key {
            None => copy_media(client, &media, item.size, output, report).await,
            Some(key) => {
                let total = crypto::encrypted_file_size(item.size);
                let (encrypted, received) = tokio::io::duplex(256 * 1024);
                tokio::try_join!(
                    crypto::decrypt_file(key, item.size, encrypted, output),
                    copy_media(client, &media, total, received, report)
                )
                .map(|_| ())
            }
        }
    };
    tokio::select! {
        biased;
        () = cancel.notified() => return Ok(None),
        received = receive => received.map_err(|error| match error.kind() {
            io::ErrorKind::UnexpectedEof
            | io::ErrorKind::InvalidData
            | io::ErrorKind::BrokenPipe => {
                "The file on Telegram is incomplete or was changed, so it wasn't saved.".to_string()
            }
            _ => format!("Could not download the file: {error}"),
        })?,
    }
    Ok(Some(part))
}

/// The item as last listed, which is what the user sees on screen.
pub(super) fn cached_item(channel_id: i64, message_id: i32) -> Result<FileItem, String> {
    cache::read(&util::app_data_dir()?, channel_id)
        .items
        .unwrap_or_default()
        .into_iter()
        .find(|item| item.message_id == message_id)
        .ok_or_else(|| "This file isn't in the channel anymore. Reopen the channel.".to_string())
}

/// Downloads a file as a transfer the user can watch and hands it to `keep`. Returns whether
/// that worked; a failure is reported on the transfer.
async fn transfer_file(
    service: &TelegramService,
    item: &FileItem,
    access_hash: i64,
    on_event: &Channel<TransferEvent>,
    keep: impl FnOnce(PartFile) -> Result<(), String>,
) -> bool {
    let transfer = Transfer::queue(service, &item.name, item.size, None, on_event);
    let fetched = fetch_file(service, item, access_hash, &transfer.cancel, |percent| {
        transfer.report(percent)
    })
    .await;
    let state = match fetched.and_then(|part| part.map(keep).transpose()) {
        Ok(Some(())) => TransferState::Done { item: None },
        Ok(None) => TransferState::Cancelled,
        Err(error) => TransferState::Failed { error },
    };
    let done = matches!(state, TransferState::Done { .. });
    transfer.finish(service, state);
    done
}

async fn pick_destination(window: &WebviewWindow, name: &str) -> Result<Option<PathBuf>, String> {
    let (sender, picked) = oneshot::channel();
    window
        .dialog()
        .file()
        .set_parent(window)
        .set_file_name(safe_file_name(name))
        .save_file(move |file| {
            let _ = sender.send(file);
        });
    picked
        .await
        .map_err(|_| "The save dialog closed unexpectedly".to_string())?
        .map(|file| file.into_path().map_err(|error| error.to_string()))
        .transpose()
}

/// Lets the user pick where to save a file, then downloads it there.
#[tauri::command]
pub(crate) async fn download_file(
    channel_id: i64,
    access_hash: i64,
    message_id: i32,
    on_event: Channel<TransferEvent>,
    window: WebviewWindow,
    state: State<'_, TelegramState>,
) -> Result<(), String> {
    let service = state.service().await?;
    let item = cached_item(channel_id, message_id)?;
    let Some(destination) = pick_destination(&window, &item.name).await? else {
        return Ok(());
    };
    let opened = opened_file(&item)?;
    if opened.is_file() {
        return save_copy(&opened, &destination);
    }
    transfer_file(&service, &item, access_hash, &on_event, |part| {
        save_copy(&part.0, &destination)
    })
    .await;
    Ok(())
}

/// Opens a file in its default app, downloading it first unless it was opened before.
/// shortcut: opened copies stay until logout, add a size limit when they take too much space.
#[tauri::command]
pub(crate) async fn open_file(
    channel_id: i64,
    access_hash: i64,
    message_id: i32,
    on_event: Channel<TransferEvent>,
    state: State<'_, TelegramState>,
) -> Result<(), String> {
    let service = state.service().await?;
    let item = cached_item(channel_id, message_id)?;
    let path = opened_file(&item)?;
    if !path.is_file()
        && !transfer_file(&service, &item, access_hash, &on_event, |part| {
            part.keep_as(&path)
        })
        .await
    {
        return Ok(());
    }
    open::that(&path).map_err(|error| format!("No app could open this file: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    fn test_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dacin-test-{name}-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// The contents of a 5.5-piece file, where every piece differs.
    fn contents() -> Vec<u8> {
        (0..11 * PIECE_SIZE as usize / 2)
            .map(|i| (i / 1000) as u8)
            .collect()
    }

    fn piece(contents: &[u8], index: i32) -> Vec<u8> {
        let mut pieces = contents.chunks(PIECE_SIZE as usize);
        pieces.nth(index as usize).unwrap_or_default().to_vec()
    }

    #[tokio::test]
    async fn pieces_arriving_out_of_order_are_written_in_order_four_at_once() {
        let contents = contents();
        let (running, most) = (Cell::new(0), Cell::new(0));
        let fetch = async |index: i32| {
            running.set(running.get() + 1);
            most.set(most.get().max(running.get()));
            // Later pieces arrive first.
            for _ in 0..10 - index {
                tokio::task::yield_now().await;
            }
            running.set(running.get() - 1);
            Ok(piece(&contents, index))
        };
        let (mut written, mut percents) = (Vec::new(), Vec::new());
        copy_pieces(contents.len() as u64, fetch, &mut written, |percent| {
            percents.push(percent)
        })
        .await
        .unwrap();
        assert!(written == contents);
        assert_eq!(most.get(), PIECES_AT_ONCE);
        assert_eq!(percents, [0, 18, 36, 54, 72, 90, 100]);
    }

    #[tokio::test]
    async fn a_missing_or_failed_piece_fails_the_download() {
        let contents = contents();
        let total = contents.len() as u64;
        let short = async |index: i32| Ok(piece(&contents, if index == 5 { 9 } else { index }));
        let error = copy_pieces(total, short, Vec::new(), |_| {}).await;
        assert_eq!(error.unwrap_err().kind(), io::ErrorKind::UnexpectedEof);

        let failing = async |index: i32| match index {
            2 => Err(io::Error::other("no answer")),
            _ => Ok(piece(&contents, index)),
        };
        let error = copy_pieces(total, failing, Vec::new(), |_| {}).await;
        assert_eq!(error.unwrap_err().to_string(), "no answer");
    }

    #[test]
    fn file_names_cannot_leave_their_folder() {
        assert_eq!(safe_file_name("Report v2.pdf"), "Report v2.pdf");
        assert_eq!(safe_file_name("../../.zshrc"), ".._.._.zshrc");
        assert_eq!(safe_file_name("a/b\\c:d\0e\nf"), "a_b_c_d_e_f");
        for name in ["", ".", "..", "  "] {
            assert_eq!(safe_file_name(name), "file", "{name:?}");
        }
    }

    #[test]
    fn a_download_keeps_its_extension_unless_that_makes_the_name_too_long() {
        let dir = test_dir("extension");
        let extension = |name: &str| {
            let part = PartFile::new(&dir, name).unwrap();
            std::fs::write(&part.0, b"data").unwrap();
            part.0.extension().map(|e| e.to_string_lossy().into_owned())
        };
        assert_eq!(extension("logo.svg").as_deref(), Some("svg"));
        assert_eq!(extension("README"), None);
        assert_eq!(extension(&format!("a.{}", "b".repeat(250))), None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn forgetting_a_file_removes_its_opened_copy_and_thumbnail_only() {
        let dir = test_dir("forget");
        let write = |path: PathBuf| {
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, b"data").unwrap();
            path
        };
        let gone = [
            write(dir.join("7").join("3").join("a.png")),
            write(thumbnail_path(&dir, 7, 3)),
        ];
        let kept = [
            write(dir.join("7").join("4").join("b.png")),
            write(thumbnail_path(&dir, 7, 4)),
        ];
        remove_local_copies(&dir, 7, Some(3)).unwrap();
        assert!(gone.iter().all(|path| !path.exists()));
        assert!(kept.iter().all(|path| path.exists()));

        remove_local_copies(&dir, 7, Some(3)).unwrap();
        remove_local_copies(&dir, 7, None).unwrap();
        assert!(kept.iter().all(|path| !path.exists()));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn an_abandoned_download_leaves_no_file() {
        let dir = test_dir("part");
        let part = PartFile::new(&dir, "a.txt").unwrap();
        std::fs::write(&part.0, b"half").unwrap();
        let path = part.0.clone();
        drop(part);
        assert!(!path.exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn an_opened_copy_is_read_only_and_replaces_the_one_under_an_old_name() {
        let dir = test_dir("opened");
        let folder = dir.join("7").join("3");
        for name in ["old.txt", "new.txt"] {
            let part = PartFile::new(&dir, name).unwrap();
            std::fs::write(&part.0, name).unwrap();
            part.keep_as(&folder.join(name)).unwrap();
        }
        assert!(!folder.join("old.txt").exists());
        assert_eq!(std::fs::read(folder.join("new.txt")).unwrap(), b"new.txt");
        assert!(std::fs::metadata(folder.join("new.txt"))
            .unwrap()
            .permissions()
            .readonly());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn saving_a_read_only_copy_gives_a_file_that_can_be_edited() {
        let dir = test_dir("save");
        let opened = dir.join("7").join("3").join("a.txt");
        let part = PartFile::new(&dir, "a.txt").unwrap();
        std::fs::write(&part.0, b"data").unwrap();
        part.keep_as(&opened).unwrap();

        let saved = dir.join("saved.txt");
        save_copy(&opened, &saved).unwrap();
        assert_eq!(std::fs::read(&saved).unwrap(), b"data");
        assert!(!std::fs::metadata(&saved).unwrap().permissions().readonly());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
