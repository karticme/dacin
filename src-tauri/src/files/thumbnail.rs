//! Thumbnails of images, videos, PDFs and fonts. The window draws them, because it can already
//! decode all of these; this file finds the contents to draw and keeps the results on disk.

use crate::files::download::{cached_item, fetch_file, opened_file, PartFile};
use crate::types::{FileItem, TelegramService, TelegramState};
use crate::util;
use base64::Engine;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use tauri::{AppHandle, Manager, State};
use tokio::sync::Notify;

/// A bigger file that isn't on this device keeps its icon instead of being downloaded just for
/// a thumbnail.
const MAX_FETCH_SIZE: u64 = 50 * 1024 * 1024;

/// A file's contents on this device.
pub(crate) enum ThumbnailSource {
    /// A file that stays: the one the user uploaded, or its opened copy.
    OnDisk(PathBuf),
    /// Downloaded for the thumbnail, deleted when dropped.
    Download(PartFile),
}

impl ThumbnailSource {
    fn path(&self) -> &Path {
        match self {
            Self::OnDisk(path) => path,
            Self::Download(part) => &part.0,
        }
    }
}

/// Contents waiting for their thumbnail, by channel and document message id.
#[derive(Default)]
pub(crate) struct ThumbnailSources(Mutex<HashMap<(i64, i32), ThumbnailSource>>);

impl ThumbnailSources {
    fn lock(&self) -> MutexGuard<'_, HashMap<(i64, i32), ThumbnailSource>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Remembers the file an item was uploaded from, so it isn't downloaded again.
    pub(super) fn add_uploaded(&self, item: &FileItem, path: PathBuf) {
        if let Some(document_id) = item.document_message_id {
            self.lock().insert(
                (item.channel_id, document_id),
                ThumbnailSource::OnDisk(path),
            );
        }
    }

    fn find(&self, channel_id: i64, document_id: i32, size: u64) -> Option<PathBuf> {
        self.lock()
            .get(&(channel_id, document_id))
            .map(|source| source.path().to_path_buf())
            .filter(|path| has_size(path, size))
    }

    /// Keeps a finished thumbnail. Only files that `source_path` handed out can get one.
    pub(crate) fn finish(
        &self,
        cache_dir: &Path,
        channel_id: i64,
        document_id: i32,
        image: &[u8],
    ) -> Result<(), String> {
        self.lock()
            .remove(&(channel_id, document_id))
            .ok_or("No thumbnail was being made for this file.")?;
        util::write_atomic(&thumbnail_path(cache_dir, channel_id, document_id), image)
    }
}

/// Must match the asset protocol scope in tauri.conf.json, or the window can't show it.
pub(super) fn thumbnail_path(cache_dir: &Path, channel_id: i64, document_id: i32) -> PathBuf {
    cache_dir
        .join(channel_id.to_string())
        .join(format!("{document_id}.thumb"))
}

/// `None` until a thumbnail was made. An empty path means this file can't have one.
fn saved_thumbnail(path: PathBuf) -> Option<PathBuf> {
    let size = std::fs::metadata(&path).ok()?.len();
    Some(if size == 0 { PathBuf::new() } else { path })
}

/// Whether `path` still holds a file this big, so probably the one that was uploaded.
fn has_size(path: &Path, size: u64) -> bool {
    std::fs::metadata(path).is_ok_and(|metadata| metadata.is_file() && metadata.len() == size)
}

/// Where the item's contents are on this device, downloading them if needed. `None` when that
/// would be too much to download.
pub(crate) async fn source_path(
    service: &TelegramService,
    item: &FileItem,
    access_hash: i64,
) -> Result<Option<PathBuf>, String> {
    let sources = &service.thumbnail_sources;
    let document_id = item.document_message_id.ok_or("This item has no file.")?;
    if let Some(path) = sources.find(item.channel_id, document_id, item.size) {
        return Ok(Some(path));
    }

    let opened = opened_file(&util::file_cache_dir()?, item)?;
    let source = if has_size(&opened, item.size) {
        ThumbnailSource::OnDisk(opened)
    } else if item.size > MAX_FETCH_SIZE {
        return Ok(None);
    } else {
        match fetch_file(service, item, access_hash, &Notify::new(), |_| {}).await? {
            Some(part) => ThumbnailSource::Download(part),
            None => return Ok(None),
        }
    };
    let path = source.path().to_path_buf();
    sources
        .lock()
        .insert((item.channel_id, document_id), source);
    Ok(Some(path))
}

#[tauri::command]
pub(crate) fn get_thumbnail(channel_id: i64, document_id: i32) -> Result<Option<PathBuf>, String> {
    let path = thumbnail_path(&util::file_cache_dir()?, channel_id, document_id);
    Ok(saved_thumbnail(path))
}

fn allow_in_window(app: &AppHandle, path: &Path) -> Result<(), String> {
    app.asset_protocol_scope()
        .allow_file(path)
        .map_err(|error| error.to_string())
}

/// Gives the window a file that is being uploaded, to show a thumbnail in the meantime. `None`
/// once the upload ended.
#[tauri::command]
pub(crate) async fn get_upload_source(
    id: String,
    app: AppHandle,
    state: State<'_, TelegramState>,
) -> Result<Option<PathBuf>, String> {
    let service = state.service().await?;
    let path = service
        .transfers
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .get(&id)
        .and_then(|transfer| transfer.source.clone());
    if let Some(path) = &path {
        allow_in_window(&app, path)?;
    }
    Ok(path)
}

/// Gives the window a file to draw a thumbnail from; `save_thumbnail` ends that.
#[tauri::command]
pub(crate) async fn get_thumbnail_source(
    channel_id: i64,
    access_hash: i64,
    message_id: i32,
    app: AppHandle,
    state: State<'_, TelegramState>,
) -> Result<Option<PathBuf>, String> {
    let service = state.service().await?;
    let item = cached_item(channel_id, message_id)?;
    let path = source_path(&service, &item, access_hash).await?;
    if let Some(path) = &path {
        allow_in_window(&app, path)?;
    }
    Ok(path)
}

/// Keeps a thumbnail (base64). An empty one marks a file that can't have a thumbnail, so it
/// isn't downloaded again.
#[tauri::command]
pub(crate) async fn save_thumbnail(
    channel_id: i64,
    document_id: i32,
    image: String,
    state: State<'_, TelegramState>,
) -> Result<(), String> {
    let image = util::BASE64
        .decode(image)
        .map_err(|error| error.to_string())?;
    state.service().await?.thumbnail_sources.finish(
        &util::file_cache_dir()?,
        channel_id,
        document_id,
        &image,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dacin-test-{name}-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn uploaded(path: &Path) -> ThumbnailSources {
        let sources = ThumbnailSources::default();
        sources
            .lock()
            .insert((7, 3), ThumbnailSource::OnDisk(path.to_path_buf()));
        sources
    }

    #[test]
    fn a_thumbnail_is_kept_once_and_only_for_a_file_that_was_handed_out() {
        let dir = test_dir("thumbnail");
        let sources = uploaded(&dir.join("photo.png"));
        let saved = |document_id| saved_thumbnail(thumbnail_path(&dir, 7, document_id));

        assert_eq!(saved(3), None);
        assert!(sources.finish(&dir, 7, 4, b"image").is_err());
        sources.finish(&dir, 7, 3, b"image").unwrap();
        assert_eq!(saved(3), Some(thumbnail_path(&dir, 7, 3)));
        assert!(sources.finish(&dir, 7, 3, b"again").is_err());
        assert_eq!(saved(4), None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_file_that_cannot_have_a_thumbnail_is_remembered() {
        let dir = test_dir("no-thumbnail");
        uploaded(&dir).finish(&dir, 7, 3, b"").unwrap();
        assert_eq!(
            saved_thumbnail(thumbnail_path(&dir, 7, 3)),
            Some(PathBuf::new())
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn an_uploaded_file_that_changed_or_moved_is_not_used() {
        let dir = test_dir("source");
        let path = dir.join("photo.png");
        let sources = uploaded(&path);
        assert_eq!(sources.find(7, 3, 5), None);
        std::fs::write(&path, b"image").unwrap();
        assert_eq!(sources.find(7, 3, 5), Some(path.clone()));
        std::fs::write(&path, b"other image").unwrap();
        assert_eq!(sources.find(7, 3, 5), None);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
