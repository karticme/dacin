use crate::files::cache::{self, remove_item, upsert_item};
use crate::files::download::forget_local_copies;
use crate::files::storage::{
    encrypt_meta, list_channel_items, meta_to_item, parse_message_text, setup_channel,
    with_channel_peer,
};
use crate::types::{FileItem, InnerMeta, TelegramService, TelegramState};
use grammers_client::message::{InputMessage, Message};
use grammers_client::{tl, Client};
use grammers_session::types::PeerRef;
use std::collections::{HashMap, HashSet};
use tauri::State;
use uuid::Uuid;

/// Messages deleted per request, the batch size other Telegram clients use.
const DELETE_BATCH: usize = 100;

/// The channel's metadata key, copied out so the key map isn't locked during network calls.
pub(super) async fn channel_key(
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

/// Sends the message that describes a new item and adds the item to the cache.
pub(super) async fn save_new_item(
    service: &TelegramService,
    channel_id: i64,
    access_hash: i64,
    key: Option<&[u8; 32]>,
    meta: InnerMeta,
) -> Result<FileItem, String> {
    let text = metadata_text(key, &meta)?;

    service.item_cache.begin_change(channel_id);
    let client = &service.client;
    let message: Message = with_channel_peer(client, channel_id, access_hash, |peer| {
        let text = text.clone();
        async move {
            client
                .send_message(peer, InputMessage::from(text))
                .await
                .map_err(|error| format!("Failed to save the item: {error}"))
        }
    })
    .await?;

    let item = meta_to_item(meta, channel_id, message.id());
    record_change(service, channel_id, |items| {
        upsert_item(items, item.clone())
    });
    Ok(item)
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
    save_new_item(service, channel_id, access_hash, key.as_ref(), meta).await
}

/// The message with this id, or `None` when it was deleted.
pub(crate) async fn find_message(
    client: &Client,
    peer: PeerRef,
    message_id: i32,
) -> Result<Option<Message>, String> {
    let messages = client
        .get_messages_by_id(peer, &[message_id])
        .await
        .map_err(|error| format!("Failed to get message: {error}"))?;
    // Telegram answers with an empty message for a deleted one, and grammers passes it on.
    Ok(messages
        .into_iter()
        .flatten()
        .find(|message| !matches!(message.raw, tl::enums::Message::Empty(_))))
}

/// Changes the metadata of one item and records it in the cache.
async fn edit_item(
    service: &TelegramService,
    channel_id: i64,
    access_hash: i64,
    message_id: i32,
    key: Option<&[u8; 32]>,
    change: impl FnOnce(&mut InnerMeta),
) -> Result<FileItem, String> {
    let client = &service.client;
    let (peer, message) = with_channel_peer(client, channel_id, access_hash, |peer| async move {
        Ok((peer, find_message(client, peer, message_id).await?))
    })
    .await?;

    let message = message.ok_or("This item was deleted on another device.")?;
    let mut meta = parse_message_text(message.text(), key)
        .ok_or_else(|| "Failed to parse item metadata from message".to_string())?;
    change(&mut meta);
    meta.u = crate::util::now_rfc3339();
    let new_text = metadata_text(key, &meta)?;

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
    edit_item(
        service,
        channel_id,
        access_hash,
        message_id,
        key.as_ref(),
        |meta| meta.n = new_name,
    )
    .await
}

/// Refuses a move that would put a folder inside itself, where nothing could reach it anymore.
/// An empty `target` is the top level.
fn check_move(items: &[FileItem], moved_ids: &[&str], target: &str) -> Result<(), String> {
    if target.is_empty() {
        return Ok(());
    }
    let by_id: HashMap<&str, &FileItem> =
        items.iter().map(|item| (item.id.as_str(), item)).collect();
    if !by_id
        .get(target)
        .is_some_and(|item| item.item_type == "folder")
    {
        return Err("That folder isn't in the channel anymore.".to_string());
    }
    let mut visited = HashSet::new();
    let mut folder = Some(target);
    while let Some(id) = folder.filter(|id| visited.insert(*id)) {
        if moved_ids.contains(&id) {
            return Err("A folder can't be moved into itself.".to_string());
        }
        folder = by_id
            .get(id)
            .map(|item| item.parent_id.as_str())
            .filter(|parent| !parent.is_empty());
    }
    Ok(())
}

/// Moves items into the folder `parent_id`, or to the top level when it is empty. Returns the
/// moved items.
pub(crate) async fn move_folder_items(
    service: &TelegramService,
    channel_id: i64,
    access_hash: i64,
    message_ids: &[i32],
    parent_id: &str,
    encrypted: bool,
) -> Result<Vec<FileItem>, String> {
    setup_channel(service, channel_id, access_hash, encrypted).await?;
    let key = channel_key(service, channel_id, encrypted).await?;
    let items = match cache::read(&crate::util::app_data_dir()?, channel_id).items {
        Some(items) => items,
        None => {
            list_channel_items(service, channel_id, access_hash, encrypted)
                .await?
                .items
        }
    };
    let moved: Vec<&FileItem> = message_ids
        .iter()
        .map(|id| {
            items
                .iter()
                .find(|item| item.message_id == *id)
                .ok_or("An item isn't in the channel anymore. Reopen the channel.")
        })
        .collect::<Result<_, _>>()?;
    let moved_ids: Vec<&str> = moved.iter().map(|item| item.id.as_str()).collect();
    check_move(&items, &moved_ids, parent_id)?;

    let mut done = Vec::new();
    for item in moved.into_iter().filter(|item| item.parent_id != parent_id) {
        let parent_id = parent_id.to_string();
        done.push(
            edit_item(
                service,
                channel_id,
                access_hash,
                item.message_id,
                key.as_ref(),
                |meta| meta.p = parent_id,
            )
            .await?,
        );
    }
    Ok(done)
}

/// `root` followed by everything inside it at any depth; each folder comes before its contents.
fn with_contents(items: &[FileItem], root: FileItem) -> Vec<FileItem> {
    let mut visited = HashSet::new();
    let mut folders = vec![root.id.clone()];
    let mut found = vec![root];
    while let Some(folder) = folders.pop() {
        for item in items.iter().filter(|item| item.parent_id == folder) {
            found.push(item.clone());
            if !visited.contains(&item.id) {
                folders.push(item.id.clone());
            }
        }
        visited.insert(folder);
    }
    found
}

/// The messages that make up `items`, last item first. Deleting in this order means a failure
/// part-way never leaves something behind inside a folder that is already gone.
fn messages_to_delete(items: &[FileItem]) -> Vec<i32> {
    items
        .iter()
        .rev()
        .flat_map(|item| {
            item.document_message_id
                .into_iter()
                .chain([item.message_id])
        })
        .collect()
}

/// Deletes a file, or a folder with everything inside it. Returns the ids of the deleted items.
pub(crate) async fn delete_folder_item(
    service: &TelegramService,
    channel_id: i64,
    access_hash: i64,
    message_id: i32,
    encrypted: bool,
) -> Result<Vec<String>, String> {
    // Without the key a folder's contents can't be found, and they would stay behind unseen.
    setup_channel(service, channel_id, access_hash, encrypted).await?;
    let key = channel_key(service, channel_id, encrypted).await?;

    let client = &service.client;
    let (peer, message) = with_channel_peer(client, channel_id, access_hash, |peer| async move {
        Ok((peer, find_message(client, peer, message_id).await?))
    })
    .await?;
    let Some(message) = message else {
        // Already deleted on another device.
        record_change(service, channel_id, |items| remove_item(items, message_id));
        return Ok(Vec::new());
    };

    let meta = parse_message_text(message.text(), key.as_ref())
        .ok_or_else(|| "This item couldn't be read, so it wasn't deleted.".to_string())?;
    let item = meta_to_item(meta, channel_id, message_id);
    let doomed = if item.item_type == "folder" {
        // Listed fresh: the cache may not know files added on another device.
        let listing = list_channel_items(service, channel_id, access_hash, encrypted).await?;
        with_contents(&listing.items, item)
    } else {
        vec![item]
    };

    for batch in messages_to_delete(&doomed).chunks(DELETE_BATCH) {
        service.item_cache.begin_change(channel_id);
        client
            .delete_messages(peer, batch)
            .await
            .map_err(|error| format!("Failed to delete messages: {error}"))?;
        record_change(service, channel_id, |items| {
            items.retain(|item| !batch.contains(&item.message_id))
        });
    }
    for document_id in doomed.iter().filter_map(|item| item.document_message_id) {
        forget_local_copies(channel_id, Some(document_id));
    }
    Ok(doomed.into_iter().map(|item| item.id).collect())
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
pub(crate) async fn move_items(
    channel_id: i64,
    access_hash: i64,
    message_ids: Vec<i32>,
    parent_id: String,
    encrypted: bool,
    state: State<'_, TelegramState>,
) -> Result<Vec<FileItem>, String> {
    let service = state.service().await?;
    move_folder_items(
        &service,
        channel_id,
        access_hash,
        &message_ids,
        &parent_id,
        encrypted,
    )
    .await
}

#[tauri::command]
pub(crate) async fn delete_item(
    channel_id: i64,
    access_hash: i64,
    message_id: i32,
    encrypted: bool,
    state: State<'_, TelegramState>,
) -> Result<Vec<String>, String> {
    let service = state.service().await?;
    delete_folder_item(&service, channel_id, access_hash, message_id, encrypted).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: &str, parent_id: &str, message_id: i32, document: Option<i32>) -> FileItem {
        FileItem {
            id: id.to_string(),
            name: id.to_string(),
            item_type: if document.is_some() { "file" } else { "folder" }.to_string(),
            mime_type: String::new(),
            size: 0,
            parent_id: parent_id.to_string(),
            channel_id: 7,
            message_id,
            document_message_id: document,
            created_at: String::new(),
            updated_at: String::new(),
            encrypted_file_key: None,
        }
    }

    #[test]
    fn deleting_a_folder_covers_everything_inside_it_and_nothing_else() {
        let items = [
            item("deep.txt", "inner", 14, Some(13)),
            item("sibling.txt", "other", 12, Some(11)),
            item("photo.png", "trip", 10, Some(9)),
            item("inner", "trip", 8, None),
            item("other", "", 7, None),
            item("trip", "", 6, None),
            item("top.txt", "", 5, Some(4)),
        ];
        let doomed = with_contents(&items, items[5].clone());
        let mut ids: Vec<&str> = doomed.iter().map(|item| item.id.as_str()).collect();
        ids.sort_unstable();
        assert_eq!(ids, ["deep.txt", "inner", "photo.png", "trip"]);
    }

    #[test]
    fn inner_items_are_deleted_before_the_folders_that_show_them() {
        let items = [
            item("trip", "", 6, None),
            item("inner", "trip", 8, None),
            item("deep.txt", "inner", 14, Some(13)),
        ];
        let messages = messages_to_delete(&with_contents(&items, items[0].clone()));
        assert_eq!(messages, [13, 14, 8, 6]);
    }

    #[test]
    fn a_file_is_deleted_alone() {
        let items = [item("a", "", 2, Some(1)), item("b", "", 4, Some(3))];
        assert_eq!(
            messages_to_delete(&with_contents(&items, items[0].clone())),
            [1, 2]
        );
    }

    #[test]
    fn items_can_move_into_any_folder_outside_themselves() {
        let items = [
            item("trip", "", 6, None),
            item("inner", "trip", 8, None),
            item("deep", "inner", 9, None),
            item("photo.png", "trip", 10, Some(11)),
            item("other", "", 7, None),
        ];
        let moved = |ids: &[&str], target| check_move(&items, ids, target);
        assert!(moved(&["photo.png"], "other").is_ok());
        assert!(moved(&["inner", "photo.png"], "").is_ok());
        assert!(moved(&["trip"], "other").is_ok());

        for target in ["trip", "inner", "deep"] {
            assert!(moved(&["trip"], target)
                .unwrap_err()
                .contains("into itself"));
        }
        assert!(moved(&["photo.png"], "photo.png")
            .unwrap_err()
            .contains("folder"));
        assert!(moved(&["photo.png"], "gone")
            .unwrap_err()
            .contains("folder"));
    }

    #[test]
    fn a_move_into_folders_that_contain_each_other_ends() {
        let items = [item("a", "b", 1, None), item("b", "a", 2, None)];
        assert!(check_move(&items, &["x"], "a").is_ok());
    }

    #[test]
    fn folders_that_contain_each_other_do_not_loop_forever() {
        let items = [item("a", "b", 1, None), item("b", "a", 2, None)];
        let messages = messages_to_delete(&with_contents(&items, items[0].clone()));
        assert!(messages.contains(&1) && messages.contains(&2));
    }
}
