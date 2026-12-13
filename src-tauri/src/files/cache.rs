//! On-disk cache of each channel's file and folder metadata. A channel opens from this
//! cache at once; the listing from Telegram then replaces it in the background.

use crate::files::storage::ChannelConfig;
use crate::types::FileItem;
use crate::util;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

/// Bump when the file format changes; files in an older format are ignored and rebuilt.
const CACHE_VERSION: u32 = 1;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub(crate) struct ChannelCache {
    version: u32,
    /// An encrypted channel's config. Not secret: the channel stores it too.
    #[serde(flatten)]
    pub config: Option<ChannelConfig>,
    /// Every item in the channel, newest first; `None` until a full listing is saved.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items: Option<Vec<FileItem>>,
}

fn cache_file(data_dir: &Path, channel_id: i64) -> PathBuf {
    data_dir
        .join(util::ITEM_CACHE_DIR)
        .join(format!("{channel_id}.json"))
}

/// A channel's cache; a missing, unreadable or outdated file reads as empty.
pub(crate) fn read(data_dir: &Path, channel_id: i64) -> ChannelCache {
    std::fs::read(cache_file(data_dir, channel_id))
        .ok()
        .and_then(|data| serde_json::from_slice::<ChannelCache>(&data).ok())
        .filter(|cache| cache.version == CACHE_VERSION)
        .unwrap_or_default()
}

fn write(data_dir: &Path, channel_id: i64, cache: ChannelCache) -> Result<(), String> {
    let cache = ChannelCache {
        version: CACHE_VERSION,
        ..cache
    };
    let data = serde_json::to_vec(&cache).map_err(|error| error.to_string())?;
    util::write_atomic(&cache_file(data_dir, channel_id), &data)
}

/// Puts `item` where its message already is, or first when it's new (listings are newest first).
pub(crate) fn upsert_item(items: &mut Vec<FileItem>, item: FileItem) {
    match items
        .iter_mut()
        .find(|existing| existing.message_id == item.message_id)
    {
        Some(existing) => *existing = item,
        None => items.insert(0, item),
    }
}

/// Drops the item stored in message `message_id`.
pub(crate) fn remove_item(items: &mut Vec<FileItem>, message_id: i32) {
    items.retain(|item| item.message_id != message_id);
}

/// Serialises cache writes and counts changes to each channel, so a background listing that
/// started before a change can't overwrite it.
#[derive(Default)]
pub(crate) struct ItemCache {
    revisions: Mutex<HashMap<i64, u64>>,
}

impl ItemCache {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<i64, u64>> {
        self.revisions
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn revision(&self, channel_id: i64) -> u64 {
        self.lock().get(&channel_id).copied().unwrap_or(0)
    }

    /// Marks that a change to the channel has started.
    pub(crate) fn begin_change(&self, channel_id: i64) {
        *self.lock().entry(channel_id).or_default() += 1;
    }

    /// Applies a finished change to the cached items, if the channel has a cached listing.
    pub(crate) fn finish_change(
        &self,
        data_dir: &Path,
        channel_id: i64,
        change: impl FnOnce(&mut Vec<FileItem>),
    ) -> Result<(), String> {
        let mut revisions = self.lock();
        *revisions.entry(channel_id).or_default() += 1;
        let mut cache = read(data_dir, channel_id);
        let Some(items) = cache.items.as_mut() else {
            return Ok(());
        };
        change(items);
        write(data_dir, channel_id, cache)
    }

    /// Saves a listing fetched since `revision`. Saves nothing and returns `false` when the
    /// channel changed in the meantime.
    pub(crate) fn save_listing(
        &self,
        data_dir: &Path,
        channel_id: i64,
        revision: u64,
        items: &[FileItem],
    ) -> Result<bool, String> {
        let revisions = self.lock();
        if revisions.get(&channel_id).copied().unwrap_or(0) != revision {
            return Ok(false);
        }
        let cache = ChannelCache {
            items: Some(items.to_vec()),
            ..read(data_dir, channel_id)
        };
        write(data_dir, channel_id, cache)?;
        Ok(true)
    }

    pub(crate) fn save_config(
        &self,
        data_dir: &Path,
        channel_id: i64,
        config: ChannelConfig,
    ) -> Result<(), String> {
        let _revisions = self.lock();
        let cache = ChannelCache {
            config: Some(config),
            ..read(data_dir, channel_id)
        };
        write(data_dir, channel_id, cache)
    }

    /// Starts the cache of a channel that was just created, so it opens without Telegram.
    pub(crate) fn save_new_channel(
        &self,
        data_dir: &Path,
        channel_id: i64,
        config: Option<ChannelConfig>,
    ) -> Result<(), String> {
        let _revisions = self.lock();
        let cache = ChannelCache {
            config,
            items: Some(Vec::new()),
            ..ChannelCache::default()
        };
        write(data_dir, channel_id, cache)
    }

    pub(crate) fn remove_channel(&self, data_dir: &Path, channel_id: i64) -> Result<(), String> {
        let mut revisions = self.lock();
        revisions.remove(&channel_id);
        match std::fs::remove_file(cache_file(data_dir, channel_id)) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(format!("Could not remove the channel's cache: {error}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("dacin-test-cache-{name}-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn item(message_id: i32, name: &str) -> FileItem {
        FileItem {
            id: format!("id-{message_id}"),
            name: name.to_string(),
            item_type: "folder".to_string(),
            mime_type: "folder".to_string(),
            size: 0,
            parent_id: String::new(),
            channel_id: 7,
            message_id,
            document_message_id: None,
            created_at: "2026-12-07T00:00:00+00:00".to_string(),
            updated_at: "2026-12-07T00:00:00+00:00".to_string(),
            encrypted_file_key: None,
        }
    }

    #[test]
    fn a_channel_without_a_cache_file_reads_as_empty() {
        let dir = test_dir("missing");
        assert_eq!(read(&dir, 7), ChannelCache::default());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_saved_listing_reads_back() {
        let dir = test_dir("listing");
        let cache = ItemCache::default();
        let items = vec![item(5, "Photos"), item(4, "Docs")];
        assert!(cache.save_listing(&dir, 7, 0, &items).unwrap());
        assert_eq!(read(&dir, 7).items, Some(items));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_corrupt_cache_file_reads_as_empty() {
        let dir = test_dir("corrupt");
        std::fs::create_dir_all(dir.join(crate::util::ITEM_CACHE_DIR)).unwrap();
        std::fs::write(cache_file(&dir, 7), b"{not json").unwrap();
        assert_eq!(read(&dir, 7), ChannelCache::default());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_cache_file_from_another_format_version_reads_as_empty() {
        let dir = test_dir("version");
        std::fs::create_dir_all(dir.join(crate::util::ITEM_CACHE_DIR)).unwrap();
        std::fs::write(cache_file(&dir, 7), br#"{"version":999,"items":[]}"#).unwrap();
        assert_eq!(read(&dir, 7), ChannelCache::default());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_listing_is_not_saved_when_the_channel_changed_while_it_loaded() {
        let dir = test_dir("stale");
        let cache = ItemCache::default();
        assert!(cache
            .save_listing(&dir, 7, 0, &[item(5, "Photos")])
            .unwrap());

        let started_at = cache.revision(7);
        cache.begin_change(7);
        assert!(!cache.save_listing(&dir, 7, started_at, &[]).unwrap());
        assert_eq!(read(&dir, 7).items, Some(vec![item(5, "Photos")]));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_finished_change_updates_the_cached_items_and_the_revision() {
        let dir = test_dir("change");
        let cache = ItemCache::default();
        cache
            .save_listing(&dir, 7, 0, &[item(5, "Photos")])
            .unwrap();
        let before = cache.revision(7);

        cache
            .finish_change(&dir, 7, |items| upsert_item(items, item(6, "Music")))
            .unwrap();

        assert!(cache.revision(7) > before);
        assert_eq!(
            read(&dir, 7).items,
            Some(vec![item(6, "Music"), item(5, "Photos")])
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_change_to_a_channel_never_listed_does_not_invent_a_listing() {
        let dir = test_dir("unlisted");
        let cache = ItemCache::default();
        cache
            .finish_change(&dir, 7, |items| upsert_item(items, item(6, "Music")))
            .unwrap();
        assert_eq!(read(&dir, 7).items, None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn starting_a_change_moves_the_revision_on() {
        let cache = ItemCache::default();
        let before = cache.revision(7);
        cache.begin_change(7);
        assert!(cache.revision(7) > before);
        assert_eq!(cache.revision(8), 0);
    }

    #[test]
    fn a_new_item_goes_first_like_in_a_listing() {
        let mut items = vec![item(5, "Photos")];
        upsert_item(&mut items, item(6, "Music"));
        assert_eq!(items, vec![item(6, "Music"), item(5, "Photos")]);
    }

    #[test]
    fn a_changed_item_keeps_its_place() {
        let mut items = vec![item(6, "Music"), item(5, "Photos")];
        upsert_item(&mut items, item(5, "Pictures"));
        assert_eq!(items, vec![item(6, "Music"), item(5, "Pictures")]);
    }

    #[test]
    fn removing_an_item_drops_only_that_message() {
        let mut items = vec![item(6, "Music"), item(5, "Photos")];
        remove_item(&mut items, 6);
        assert_eq!(items, vec![item(5, "Photos")]);
    }

    fn config() -> ChannelConfig {
        ChannelConfig {
            salt: "c2FsdA==".to_string(),
            verification: Some("dmZ5".to_string()),
        }
    }

    #[test]
    fn the_config_and_the_listing_are_kept_independently() {
        let dir = test_dir("config");
        let cache = ItemCache::default();
        cache.save_config(&dir, 7, config()).unwrap();
        cache
            .save_listing(&dir, 7, 0, &[item(5, "Photos")])
            .unwrap();
        cache.save_config(&dir, 7, config()).unwrap();

        let saved = read(&dir, 7);
        assert_eq!(saved.config, Some(config()));
        assert_eq!(saved.items, Some(vec![item(5, "Photos")]));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_cache_file_saved_before_verification_values_still_reads() {
        let dir = test_dir("salt-only");
        std::fs::create_dir_all(dir.join(crate::util::ITEM_CACHE_DIR)).unwrap();
        std::fs::write(
            cache_file(&dir, 7),
            br#"{"version":1,"salt":"c2FsdA==","items":[]}"#,
        )
        .unwrap();

        let saved = read(&dir, 7);
        assert_eq!(saved.items, Some(vec![]));
        assert_eq!(saved.config.unwrap().verification, None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_new_channel_starts_with_an_empty_listing() {
        let dir = test_dir("new");
        let cache = ItemCache::default();
        cache.save_new_channel(&dir, 7, Some(config())).unwrap();
        let saved = read(&dir, 7);
        assert_eq!(saved.items, Some(vec![]));
        assert_eq!(saved.config, Some(config()));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn removing_a_channel_deletes_its_cache_file() {
        let dir = test_dir("remove");
        let cache = ItemCache::default();
        cache.save_new_channel(&dir, 7, None).unwrap();
        cache.remove_channel(&dir, 7).unwrap();
        assert!(!cache_file(&dir, 7).exists());
        assert!(cache.remove_channel(&dir, 7).is_ok());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
