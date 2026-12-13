use crate::files::download::forget_local_copies;
use crate::types::{ChannelEntry, TelegramService, TelegramState};
use tauri::State;

use super::cache::{read_channel_cache, write_channel_cache};
use super::registry::{discover_channels, ensure_unique_name};
use super::telegram::{
    channel_bare_id, create_private_channel, delete_telegram_channel, find_peer_by_id,
    peer_from_cache, rename_telegram_channel,
};

#[tauri::command]
pub(crate) fn get_cached_channels() -> Result<Vec<ChannelEntry>, String> {
    read_channel_cache()
}

pub(crate) async fn create_channel_entry(
    service: &TelegramService,
    name: &str,
    encrypted: bool,
) -> Result<ChannelEntry, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("Channel name is required".to_string());
    }

    // Fast uniqueness check: disk cache first, only network-scan if cold cache
    let cached = read_channel_cache().unwrap_or_default();
    let name_lower = name.to_lowercase();
    let dup_in_cache = cached.iter().any(|c| c.name.to_lowercase() == name_lower);
    if dup_in_cache {
        return Err("A channel with this name already exists".to_string());
    }
    // Only scan network if cache is empty (first run)
    if cached.is_empty() {
        ensure_unique_name(&service.client, &name, None).await?;
    }

    let created =
        create_private_channel(&service.client, &service.phone().await?, &name, encrypted).await?;

    let entry = ChannelEntry {
        name,
        channel_id: channel_bare_id(&created.peer)?,
        access_hash: created.peer.auth.hash(),
        encrypted,
    };

    let mut cached = read_channel_cache().unwrap_or_default();
    if !cached.iter().any(|c| c.channel_id == entry.channel_id) {
        cached.push(entry.clone());
        cached.sort_by_key(|channel| channel.name.to_lowercase());
        write_channel_cache(&cached).ok();
    }

    // A new channel is known to be empty, so its first open needs no Telegram request.
    let config = created
        .encryption
        .as_ref()
        .map(|(config, _)| config.clone());
    let saved = crate::util::app_data_dir().and_then(|data_dir| {
        service
            .item_cache
            .save_new_channel(&data_dir, entry.channel_id, config)
    });
    if let Err(error) = saved {
        eprintln!(
            "[cache] could not start the cache of channel {}: {error}",
            entry.channel_id
        );
    }
    if let Some((_, key)) = created.encryption {
        service
            .channel_keys
            .lock()
            .await
            .insert(entry.channel_id, key);
    }

    Ok(entry)
}

#[tauri::command]
pub(crate) async fn create_channel(
    name: String,
    encrypted: bool,
    state: State<'_, TelegramState>,
) -> Result<ChannelEntry, String> {
    create_channel_entry(&*state.service().await?, &name, encrypted).await
}

/// Drops the key and cached items of a channel that no longer exists.
async fn forget_channel(service: &TelegramService, channel_id: i64) {
    service.channel_keys.lock().await.remove(&channel_id);
    let removed = crate::util::app_data_dir()
        .and_then(|data_dir| service.item_cache.remove_channel(&data_dir, channel_id));
    if let Err(error) = removed {
        eprintln!("[cache] could not remove the cache of channel {channel_id}: {error}");
    }
    forget_local_copies(channel_id, None);
}

fn gone_channel_ids(before: &[ChannelEntry], now: &[ChannelEntry]) -> Vec<i64> {
    before
        .iter()
        .map(|channel| channel.channel_id)
        .filter(|id| !now.iter().any(|channel| channel.channel_id == *id))
        .collect()
}

pub(crate) async fn list_channel_entries(
    service: &TelegramService,
) -> Result<Vec<ChannelEntry>, String> {
    // Read before asking Telegram, so a channel created meanwhile isn't mistaken for a gone one.
    let before = read_channel_cache().unwrap_or_default();
    let channels = discover_channels(&service.client, &before).await?;
    for channel_id in gone_channel_ids(&before, &channels) {
        forget_channel(service, channel_id).await;
    }
    write_channel_cache(&channels).ok();
    Ok(channels)
}

#[tauri::command]
pub(crate) async fn list_channels(
    state: State<'_, TelegramState>,
) -> Result<Vec<ChannelEntry>, String> {
    list_channel_entries(&*state.service().await?).await
}

#[tauri::command]
pub(crate) async fn rename_channel(
    channel_id: i64,
    name: String,
    state: State<'_, TelegramState>,
) -> Result<ChannelEntry, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("Channel name is required".to_string());
    }

    // Find channel in cache — no network needed
    let mut cached = read_channel_cache().unwrap_or_default();
    let channel = cached
        .iter()
        .find(|c| c.channel_id == channel_id)
        .cloned()
        .ok_or_else(|| "Channel not found in cache".to_string())?;

    // Uniqueness check against cache only
    let name_lower = name.to_lowercase();
    if cached
        .iter()
        .any(|c| c.channel_id != channel_id && c.name.to_lowercase() == name_lower)
    {
        return Err("A channel with this name already exists".to_string());
    }

    // Reconstruct peer from cached access_hash — zero dialog scan
    let peer = match peer_from_cache(channel_id, channel.access_hash) {
        Ok(p) => p,
        Err(_) => find_peer_by_id(&state.service().await?.client, channel_id).await?,
    };

    let service = state.service().await?;
    rename_telegram_channel(&service.client, &peer, &name, channel.encrypted).await?;

    let updated = ChannelEntry { name, ..channel };
    for c in &mut cached {
        if c.channel_id == channel_id {
            c.name = updated.name.clone();
        }
    }
    cached.sort_by_key(|channel| channel.name.to_lowercase());
    write_channel_cache(&cached).ok();

    Ok(updated)
}

pub(crate) async fn delete_channel_entry(
    service: &TelegramService,
    channel_id: i64,
) -> Result<(), String> {
    // Find channel in cache — no network needed
    let mut cached = read_channel_cache().unwrap_or_default();
    let channel = cached
        .iter()
        .find(|c| c.channel_id == channel_id)
        .cloned()
        .ok_or_else(|| "Channel not found in cache".to_string())?;

    // Reconstruct peer from cached access_hash — zero dialog scan
    let peer = match peer_from_cache(channel_id, channel.access_hash) {
        Ok(p) => p,
        Err(_) => find_peer_by_id(&service.client, channel_id).await?,
    };

    delete_telegram_channel(&service.client, &peer).await?;

    cached.retain(|c| c.channel_id != channel_id);
    write_channel_cache(&cached).ok();
    forget_channel(service, channel_id).await;

    Ok(())
}

#[tauri::command]
pub(crate) async fn delete_channel(
    channel_id: i64,
    state: State<'_, TelegramState>,
) -> Result<(), String> {
    delete_channel_entry(&*state.service().await?, channel_id).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn channel(channel_id: i64) -> ChannelEntry {
        ChannelEntry {
            name: format!("Channel {channel_id}"),
            channel_id,
            access_hash: 0,
            encrypted: false,
        }
    }

    #[test]
    fn only_channels_missing_from_the_new_list_are_gone() {
        let before = [channel(1), channel(2), channel(3)];
        let now = [channel(3), channel(1), channel(4)];
        assert_eq!(gone_channel_ids(&before, &now), vec![2]);
    }
}
