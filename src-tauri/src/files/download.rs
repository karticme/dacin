//! Downloads files to a place the user picks, or opens them in their default app. Contents are
//! decrypted on this device, and a file appears only after all of it arrived intact. Where a file
//! was saved is remembered, so it is opened or saved again from there while it is unchanged.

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
use serde::{Deserialize, Serialize};
use std::future::Future;
use std::io;
use std::path::{Path, PathBuf};
use std::time::SystemTime;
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
pub(super) fn opened_file(cache_dir: &Path, item: &FileItem) -> Result<PathBuf, String> {
    let document_id = item.document_message_id.ok_or("This item has no file.")?;
    Ok(cache_dir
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
    for file in [
        thumbnail_path(cache_dir, channel_id, document_id),
        saved_copy_path(cache_dir, channel_id, document_id),
    ] {
        match std::fs::remove_file(file) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error.to_string()),
            _ => {}
        }
    }
    Ok(())
}

/// Deletes the opened copy, the thumbnail and the saved location of one file, or of every file in
/// the channel. The user's saved files themselves stay.
pub(crate) fn forget_local_copies(channel_id: i64, document_id: Option<i32>) {
    let removed = util::file_cache_dir()
        .and_then(|cache_dir| remove_local_copies(&cache_dir, channel_id, document_id));
    if let Err(error) = removed {
        eprintln!("[cache] could not remove local copies: {error}");
    }
}

/// Where a file was last saved on this device, and when that copy last changed: a copy changed
/// since may not be the file in the channel anymore.
#[derive(Serialize, Deserialize)]
struct SavedCopy {
    path: PathBuf,
    modified: SystemTime,
}

/// Next to the file's thumbnail, so it is forgotten with the opened copies.
fn saved_copy_path(cache_dir: &Path, channel_id: i64, document_id: i32) -> PathBuf {
    cache_dir
        .join(channel_id.to_string())
        .join(format!("{document_id}.saved"))
}

/// Remembers `path` as the file's saved copy, as it is now.
fn remember_saved_copy(
    cache_dir: &Path,
    channel_id: i64,
    document_id: i32,
    path: &Path,
) -> Result<(), String> {
    let modified = std::fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .map_err(|error| error.to_string())?;
    let record = SavedCopy {
        path: path.to_path_buf(),
        modified,
    };
    let data = serde_json::to_vec(&record).map_err(|error| error.to_string())?;
    util::write_atomic(&saved_copy_path(cache_dir, channel_id, document_id), &data)
}

/// A name's stem and extension, as Finder splits them: "photo.png" is "photo" and ".png", and a
/// leading dot doesn't start an extension.
fn split_name(name: &str) -> (&str, &str) {
    match name.rsplit_once('.') {
        Some((stem, _)) if !stem.is_empty() => (stem, &name[stem.len()..]),
        _ => (name, ""),
    }
}

/// Whether `file_name` is how Dacin saves a file named `name`: as is, or numbered because the
/// folder had one already ("photo 2.png").
fn saved_under(file_name: &str, name: &str) -> bool {
    let name = safe_file_name(name);
    let (stem, extension) = split_name(&name);
    file_name == name
        || file_name
            .strip_prefix(stem)
            .and_then(|rest| rest.strip_prefix(' '))
            .and_then(|rest| rest.strip_suffix(extension))
            .is_some_and(|number| !number.is_empty() && number.bytes().all(|b| b.is_ascii_digit()))
}

/// The file's saved copy, if it is still there under the file's own name and size, and unchanged
/// since it was saved. The name, and refusing links, keep a tampered record from opening another
/// kind of file, such as an app or a script.
fn saved_copy(cache_dir: &Path, item: &FileItem) -> Option<PathBuf> {
    let document_id = item.document_message_id?;
    let data = std::fs::read(saved_copy_path(cache_dir, item.channel_id, document_id)).ok()?;
    let SavedCopy { path, modified } = serde_json::from_slice(&data).ok()?;
    if !saved_under(path.file_name()?.to_str()?, &item.name) {
        return None;
    }
    let metadata = std::fs::symlink_metadata(&path).ok()?;
    let unchanged = metadata.file_type().is_file()
        && metadata.len() == item.size
        && metadata.modified().ok()? == modified;
    unchanged.then_some(path)
}

/// Remembers where `item` was saved. Failing only means it is downloaded again when opened.
fn remember_saved(cache_dir: &Path, item: &FileItem, path: &Path) {
    let Some(document_id) = item.document_message_id else {
        return;
    };
    if let Err(error) = remember_saved_copy(cache_dir, item.channel_id, document_id, path) {
        eprintln!("[download] could not remember where a file was saved: {error}");
    }
}

/// A copy of the file already on this device: the one the user saved, while unchanged, or the one
/// Dacin opened.
fn local_copy(cache_dir: &Path, item: &FileItem) -> Result<Option<PathBuf>, String> {
    if let Some(saved) = saved_copy(cache_dir, item) {
        return Ok(Some(saved));
    }
    let opened = opened_file(cache_dir, item)?;
    Ok(opened.is_file().then_some(opened))
}

/// Copies only the contents, so a copy of a read-only file can be edited.
fn save_copy(source: &Path, destination: &Path) -> Result<(), String> {
    // The saved copy picked as its own destination: copying would empty it first.
    if let (Ok(source), Ok(destination)) = (source.canonicalize(), destination.canonicalize()) {
        if source == destination {
            return Ok(());
        }
    }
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

/// Where downloads go: the file the user named, or a folder for several files.
enum Destination {
    File(PathBuf),
    Folder(PathBuf),
}

impl Destination {
    /// In a folder, a name that is taken gets a number, as in Finder: "photo 2.png". Returns where
    /// the file went.
    fn save(&self, source: &Path, name: &str) -> Result<PathBuf, String> {
        let folder = match self {
            Self::File(path) => return save_copy(source, path).map(|()| path.clone()),
            Self::Folder(folder) => folder,
        };
        let name = safe_file_name(name);
        let (stem, extension) = split_name(&name);
        for number in 1.. {
            let path = match number {
                1 => folder.join(&name),
                _ => folder.join(format!("{stem} {number}{extension}")),
            };
            // Creating it only if it doesn't exist yet: nothing there is ever replaced.
            match std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&path)
            {
                Ok(_) => return save_copy(source, &path).map(|()| path),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(format!("Could not save the file: {error}")),
            }
        }
        unreachable!("the numbers never run out")
    }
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
    transfer: Transfer,
    keep: impl FnOnce(PartFile) -> Result<(), String>,
) -> bool {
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

async fn pick_folder(window: &WebviewWindow) -> Result<Option<PathBuf>, String> {
    let (sender, picked) = oneshot::channel();
    window
        .dialog()
        .file()
        .set_parent(window)
        .pick_folder(move |folder| {
            let _ = sender.send(folder);
        });
    picked
        .await
        .map_err(|_| "The folder picker closed unexpectedly".to_string())?
        .map(|folder| folder.into_path().map_err(|error| error.to_string()))
        .transpose()
}

/// Lets the user pick where to save one file, or a folder for several, then downloads them there
/// one after another.
#[tauri::command]
pub(crate) async fn download_files(
    channel_id: i64,
    access_hash: i64,
    message_ids: Vec<i32>,
    on_event: Channel<TransferEvent>,
    window: WebviewWindow,
    state: State<'_, TelegramState>,
) -> Result<(), String> {
    let service = state.service().await?;
    let items = message_ids
        .iter()
        .map(|&message_id| cached_item(channel_id, message_id))
        .collect::<Result<Vec<_>, _>>()?;
    let destination = match items.as_slice() {
        [] => return Ok(()),
        [item] => pick_destination(&window, &item.name)
            .await?
            .map(Destination::File),
        _ => pick_folder(&window).await?.map(Destination::Folder),
    };
    let Some(destination) = destination else {
        return Ok(());
    };

    let queue: Vec<_> = items
        .iter()
        .map(|item| Transfer::queue(&service, &item.name, item.size, None, &on_event))
        .collect();
    let cache_dir = util::file_cache_dir()?;
    for (item, transfer) in items.iter().zip(queue) {
        let save = |source: &Path| {
            let path = destination.save(source, &item.name)?;
            remember_saved(&cache_dir, item, &path);
            Ok(())
        };
        match local_copy(&cache_dir, item) {
            Ok(Some(source)) => {
                let state = match save(&source) {
                    Ok(()) => TransferState::Done { item: None },
                    Err(error) => TransferState::Failed { error },
                };
                transfer.finish(&service, state);
            }
            Ok(None) => {
                transfer_file(&service, item, access_hash, transfer, |part| save(&part.0)).await;
            }
            Err(error) => transfer.finish(&service, TransferState::Failed { error }),
        }
    }
    Ok(())
}

/// Opens a file in its default app: the copy saved on this device while unchanged, or the one
/// opened before, or else it is downloaded first.
/// shortcut: opened copies stay until logout, add a size limit when they take too much space.
#[tauri::command]
pub(crate) async fn open_file(
    channel_id: i64,
    access_hash: i64,
    message_id: i32,
    on_event: Channel<TransferEvent>,
    state: State<'_, TelegramState>,
) -> Result<(), String> {
    let item = cached_item(channel_id, message_id)?;
    let cache_dir = util::file_cache_dir()?;
    let path = match local_copy(&cache_dir, &item)? {
        Some(path) => path,
        None => {
            let service = state.service().await?;
            let path = opened_file(&cache_dir, &item)?;
            let transfer = Transfer::queue(&service, &item.name, item.size, None, &on_event);
            if !transfer_file(&service, &item, access_hash, transfer, |part| {
                part.keep_as(&path)
            })
            .await
            {
                return Ok(());
            }
            path
        }
    };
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
    fn forgetting_a_file_removes_its_opened_copy_thumbnail_and_saved_location_only() {
        let dir = test_dir("forget");
        let write = |path: PathBuf| {
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, b"data").unwrap();
            path
        };
        let gone = [
            write(dir.join("7").join("3").join("a.png")),
            write(thumbnail_path(&dir, 7, 3)),
            write(saved_copy_path(&dir, 7, 3)),
        ];
        let kept = [
            write(dir.join("7").join("4").join("b.png")),
            write(thumbnail_path(&dir, 7, 4)),
            write(saved_copy_path(&dir, 7, 4)),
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
    fn files_saved_into_a_folder_never_replace_one_already_there() {
        let dir = test_dir("folder");
        let source = dir.join("source");
        std::fs::write(&source, b"new").unwrap();
        let folder = dir.join("Downloads");
        std::fs::create_dir(&folder).unwrap();
        std::fs::write(folder.join("photo.png"), b"mine").unwrap();

        let save = |name| {
            let destination = Destination::Folder(folder.clone());
            destination.save(&source, name).unwrap()
        };
        assert_eq!(save("photo.png"), folder.join("photo 2.png"));
        assert_eq!(save("photo.png"), folder.join("photo 3.png"));
        assert_eq!(save("README"), folder.join("README"));
        assert_eq!(save("README"), folder.join("README 2"));
        assert_eq!(save("../escape.txt"), folder.join(".._escape.txt"));

        let read = |name: &str| std::fs::read_to_string(folder.join(name)).unwrap();
        assert_eq!(read("photo.png"), "mine");
        assert_eq!(read("photo 2.png"), "new");
        assert_eq!(read("photo 3.png"), "new");
        assert_eq!(read("README 2"), "new");
        assert_eq!(read(".._escape.txt"), "new");
        assert!(!dir.join("escape.txt").exists());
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

    #[test]
    fn saving_a_file_onto_itself_keeps_its_contents() {
        let dir = test_dir("save-itself");
        let path = dir.join("report.pdf");
        std::fs::write(&path, b"data").unwrap();
        // Picked again in the save dialog, also spelled another way.
        for destination in [path.clone(), dir.join(".").join("report.pdf")] {
            let saved = Destination::File(destination).save(&path, "report.pdf");
            assert_eq!(saved.unwrap(), path);
            assert_eq!(std::fs::read(&path).unwrap(), b"data");
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// A file saved on this device as `download_files` leaves it: written, then remembered.
    fn saved(dir: &Path, folder: &str, contents: &[u8]) -> PathBuf {
        let path = dir.join(folder).join("report.pdf");
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, contents).unwrap();
        remember_saved_copy(dir, 7, 3, &path).unwrap();
        path
    }

    #[test]
    fn a_saved_copy_is_used_while_it_is_unchanged() {
        let dir = test_dir("saved");
        let path = saved(&dir, "Desktop", b"data");
        assert_eq!(saved_copy(&dir, &report()), Some(path));
        // Not for another file of the channel, nor for this one listed with another size.
        let other = FileItem {
            document_message_id: Some(4),
            ..report()
        };
        assert_eq!(saved_copy(&dir, &other), None);
        let resized = FileItem {
            size: 5,
            ..report()
        };
        assert_eq!(saved_copy(&dir, &resized), None);
        // Saved again elsewhere: the latest place counts.
        let latest = saved(&dir, "Downloads", b"data");
        assert_eq!(saved_copy(&dir, &report()), Some(latest));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_saved_copy_that_was_edited_or_replaced_is_not_used() {
        let dir = test_dir("saved-changed");
        // Edited without changing its size: only its modification time tells.
        let path = saved(&dir, "Desktop", b"data");
        let later = std::time::SystemTime::now() + std::time::Duration::from_secs(60);
        let file = std::fs::File::options().write(true).open(&path).unwrap();
        file.set_modified(later).unwrap();
        drop(file);
        assert_eq!(saved_copy(&dir, &report()), None);
        // Edited into another size.
        let path = saved(&dir, "Desktop", b"data");
        std::fs::write(&path, b"data, edited").unwrap();
        assert_eq!(saved_copy(&dir, &report()), None);
        // Deleted, then a folder in its place.
        let path = saved(&dir, "Desktop", b"data");
        std::fs::remove_file(&path).unwrap();
        assert_eq!(saved_copy(&dir, &report()), None);
        std::fs::create_dir(&path).unwrap();
        assert_eq!(saved_copy(&dir, &report()), None);
        // A damaged record.
        std::fs::write(saved_copy_path(&dir, 7, 3), b"{not json").unwrap();
        assert_eq!(saved_copy(&dir, &report()), None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// "report.pdf", 4 bytes, the file of message 3 in channel 7.
    fn report() -> FileItem {
        FileItem {
            id: "i3".into(),
            name: "report.pdf".into(),
            item_type: "file".into(),
            mime_type: "application/pdf".into(),
            size: 4,
            parent_id: String::new(),
            channel_id: 7,
            message_id: 2,
            document_message_id: Some(3),
            created_at: String::new(),
            updated_at: String::new(),
            encrypted_file_key: None,
        }
    }

    #[test]
    fn a_file_comes_from_its_saved_copy_then_its_opened_one_then_telegram() {
        let dir = test_dir("local");
        let item = report();
        assert_eq!(local_copy(&dir, &item).unwrap(), None);
        // Opened in Dacin before.
        let opened = opened_file(&dir, &item).unwrap();
        let part = PartFile::new(&dir, &item.name).unwrap();
        std::fs::write(&part.0, b"data").unwrap();
        part.keep_as(&opened).unwrap();
        assert_eq!(local_copy(&dir, &item).unwrap(), Some(opened.clone()));
        // Saved by the user: used first while it is unchanged.
        let path = saved(&dir, "Desktop", b"data");
        assert_eq!(local_copy(&dir, &item).unwrap(), Some(path.clone()));
        std::fs::write(&path, b"data, edited").unwrap();
        assert_eq!(local_copy(&dir, &item).unwrap(), Some(opened));
        // A folder has no file.
        let folder = FileItem {
            document_message_id: None,
            ..report()
        };
        assert!(local_copy(&dir, &folder).is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn dacins_own_numbering_counts_as_the_files_name() {
        assert!(saved_under("report.pdf", "report.pdf"));
        assert!(saved_under("report 2.pdf", "report.pdf"));
        assert!(saved_under("report 12.pdf", "report.pdf"));
        assert!(saved_under("README 2", "README"));
        assert!(saved_under("a_b.txt", "a/b.txt"));
        for file_name in [
            "report.PDF",
            "report2.pdf",
            "report .pdf",
            "report x.pdf",
            "report-final.pdf",
            "report 2.pdf.command",
            "Evil.app",
        ] {
            assert!(!saved_under(file_name, "report.pdf"), "{file_name}");
        }
        assert!(!saved_under("README 2.command", "README"));
    }

    #[test]
    fn only_a_copy_saved_under_the_files_own_name_is_used() {
        let dir = test_dir("saved-name");
        let saved_as = |name: &str| {
            let path = dir.join("Desktop").join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, b"data").unwrap();
            remember_saved_copy(&dir, 7, 3, &path).unwrap();
            saved_copy(&dir, &report())
        };
        // Numbered by Dacin, because the folder had a "report.pdf" already.
        assert!(saved_as("report 2.pdf").is_some());
        // Renamed in the save dialog, or a record pointing at a script or an app.
        for name in ["report-final.pdf", "report.pdf.command", "Evil.app"] {
            assert_eq!(saved_as(name), None, "{name}");
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_link_in_place_of_the_saved_copy_is_not_followed() {
        let dir = test_dir("saved-link");
        let script = dir.join("run.command");
        std::fs::write(&script, b"data").unwrap();
        let path = dir.join("report.pdf");
        std::os::unix::fs::symlink(&script, &path).unwrap();
        remember_saved_copy(&dir, 7, 3, &path).unwrap();
        assert_eq!(saved_copy(&dir, &report()), None);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
