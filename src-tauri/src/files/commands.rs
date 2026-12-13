use crate::files::cache::{remove_item, upsert_item};
use crate::files::storage::{encrypt_meta, meta_to_item, parse_message_text, with_channel_peer};
use crate::types::{FileItem, InnerMeta, TelegramService, TelegramState};
use grammers_client::message::{InputMessage, Message};
use tauri::State;
use uuid::Uuid;

/// The channel's metadata key, copied out so the key map isn't locked during network calls.
async fn channel_key(
    service: &TelegramService,
    channel_id: i64,
    encrypted: bool,
) -> Result<Option<[u8; 32]>, String> {
    if !encrypted {
        return Ok(None);
    }
    service
        .channel_keys
        .lock()
        .await
        .get(&channel_id)
        .copied()
        .map(Some)
        .ok_or_else(|| "Channel storage not set up — key not found".to_string())
}

fn metadata_text(key: Option<&[u8; 32]>, meta: &InnerMeta) -> Result<String, String> {
    match key {
        Some(key) => encrypt_meta(key, meta),
        None => serde_json::to_string(meta).map_err(|error| error.to_string()),
    }
}

/// Applies a change that Telegram accepted to the item cache. The change already happened, so
/// a cache failure is only logged; the next listing repairs the cache.
fn record_change(
    service: &TelegramService,
    channel_id: i64,
    change: impl FnOnce(&mut Vec<FileItem>),
) {
    let result = crate::util::app_data_dir().and_then(|data_dir| {
        service
            .item_cache
            .finish_change(&data_dir, channel_id, change)
    });
    if let Err(error) = result {
        eprintln!("[cache] could not update the cache of channel {channel_id}: {error}");
    }
}

pub(crate) async fn create_folder_item(
    service: &TelegramService,
    channel_id: i64,
    access_hash: i64,
    name: &str,
    parent_id: &str,
    encrypted: bool,
) -> Result<FileItem, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("Folder name is required".to_string());
    }
    let key = channel_key(service, channel_id, encrypted).await?;

    let now = crate::util::now_rfc3339();
    let meta = InnerMeta {
        id: Uuid::new_v4().to_string(),
        n: name,
        t: "folder".to_string(),
        m: "folder".to_string(),
        s: 0,
        p: parent_id.to_string(),
        d: None,
        k: None,
        c: now.clone(),
        u: now,
    };
    let text = metadata_text(key.as_ref(), &meta)?;

    service.item_cache.begin_change(channel_id);
    let client = &service.client;
    let message: Message = with_channel_peer(client, channel_id, access_hash, |peer| {
        let text = text.clone();
        async move {
            client
                .send_message(peer, InputMessage::from(text))
                .await
                .map_err(|error| format!("Failed to send folder metadata message: {error}"))
        }
    })
    .await?;

    let item = meta_to_item(meta, channel_id, message.id());
    record_change(service, channel_id, |items| {
        upsert_item(items, item.clone())
    });
    Ok(item)
}

pub(crate) async fn rename_folder_item(
    service: &TelegramService,
    channel_id: i64,
    access_hash: i64,
    message_id: i32,
    new_name: &str,
    encrypted: bool,
) -> Result<FileItem, String> {
    let new_name = new_name.trim().to_string();
    if new_name.is_empty() {
        return Err("Item name is required".to_string());
    }
    let key = channel_key(service, channel_id, encrypted).await?;

    let client = &service.client;
    let (peer, message) = with_channel_peer(client, channel_id, access_hash, |peer| async move {
        let message = client
            .get_messages_by_id(peer, &[message_id])
            .await
            .map_err(|error| format!("Failed to get message: {error}"))?
            .into_iter()
            .flatten()
            .next()
            .ok_or_else(|| format!("Message {message_id} not found"))?;
        Ok((peer, message))
    })
    .await?;

    let mut meta = parse_message_text(message.text(), key.as_ref())
        .ok_or_else(|| "Failed to parse item metadata from message".to_string())?;
    meta.n = new_name;
    meta.u = crate::util::now_rfc3339();
    let new_text = metadata_text(key.as_ref(), &meta)?;

    service.item_cache.begin_change(channel_id);
    client
        .edit_message(peer, message_id, InputMessage::from(new_text))
        .await
        .map_err(|error| format!("Failed to edit message: {error}"))?;

    let item = meta_to_item(meta, channel_id, message_id);
    record_change(service, channel_id, |items| {
        upsert_item(items, item.clone())
    });
    Ok(item)
}

pub(crate) async fn delete_folder_item(
    service: &TelegramService,
    channel_id: i64,
    access_hash: i64,
    message_id: i32,
) -> Result<(), String> {
    let key = service.channel_keys.lock().await.get(&channel_id).copied();

    let client = &service.client;
    let (peer, message) = with_channel_peer(client, channel_id, access_hash, |peer| async move {
        let message = client
            .get_messages_by_id(peer, &[message_id])
            .await
            .map_err(|error| format!("Failed to get message: {error}"))?
            .into_iter()
            .flatten()
            .next();
        Ok((peer, message))
    })
    .await?;

    let mut delete_ids = vec![message_id];
    if let Some(document_id) = message
        .and_then(|message| parse_message_text(message.text(), key.as_ref()))
        .and_then(|meta| meta.d)
    {
        delete_ids.push(document_id);
    }

    service.item_cache.begin_change(channel_id);
    client
        .delete_messages(peer, &delete_ids)
        .await
        .map_err(|error| format!("Failed to delete messages: {error}"))?;

    record_change(service, channel_id, |items| remove_item(items, message_id));
    Ok(())
}

#[tauri::command]
pub(crate) async fn create_folder(
    channel_id: i64,
    access_hash: i64,
    name: String,
    parent_id: String,
    encrypted: bool,
    state: State<'_, TelegramState>,
) -> Result<FileItem, String> {
    let service = state.service().await?;
    create_folder_item(
        &service,
        channel_id,
        access_hash,
        &name,
        &parent_id,
        encrypted,
    )
    .await
}

#[tauri::command]
pub(crate) async fn rename_item(
    channel_id: i64,
    access_hash: i64,
    message_id: i32,
    new_name: String,
    encrypted: bool,
    state: State<'_, TelegramState>,
) -> Result<FileItem, String> {
    let service = state.service().await?;
    rename_folder_item(
        &service,
        channel_id,
        access_hash,
        message_id,
        &new_name,
        encrypted,
    )
    .await
}

#[tauri::command]
pub(crate) async fn delete_item(
    channel_id: i64,
    access_hash: i64,
    message_id: i32,
    state: State<'_, TelegramState>,
) -> Result<(), String> {
    let service = state.service().await?;
    delete_folder_item(&service, channel_id, access_hash, message_id).await
}
