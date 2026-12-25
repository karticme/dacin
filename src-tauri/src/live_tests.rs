//! Checks channel and folder handling against the real Telegram account saved on this Mac.
//! Skipped in normal test runs. Run it while Dacin is closed:
//!
//!     cargo test live_ -- --ignored --nocapture
//!
//! It works on a copy of the saved session in a temporary folder, so the app's own files are
//! never touched, and it deletes the "Dacin Test …" channels it creates, even when a check fails.

use crate::channels::commands::{create_channel_entry, delete_channel_entry, list_channel_entries};
use crate::channels::telegram::peer_from_cache;
use crate::files::cache;
use crate::files::commands::{
    create_folder_item, delete_folder_item, find_message, move_folder_items, rename_folder_item,
};
use crate::files::download::fetch_file;
use crate::files::storage::{fetch_all_items, list_channel_items, setup_channel};
use crate::files::thumbnail::source_path;
use crate::files::upload::{upload_file, UploadTarget};
use crate::types::{ChannelEntry, FileItem, TelegramService, TelegramState};
use crate::util;
use std::path::{Path, PathBuf};
use std::time::Instant;

/// Where Dacin keeps its data on macOS (`app_local_data_dir()/Dacin`).
fn saved_data_dir() -> PathBuf {
    PathBuf::from(std::env::var("HOME").expect("HOME is set"))
        .join("Library/Application Support/com.karticme.dacin/Dacin")
}

fn copy_saved_session() -> PathBuf {
    let source = saved_data_dir();
    let target = std::env::temp_dir().join(format!("dacin-live-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&target).unwrap();
    for name in [util::SESSION_FILE, util::CREDENTIALS_FILE] {
        std::fs::copy(source.join(name), target.join(name))
            .unwrap_or_else(|error| panic!("copying {name}: {error} (log in to Dacin first)"));
    }
    for suffix in ["-wal", "-shm"] {
        let name = format!("{}{suffix}", util::SESSION_FILE);
        if source.join(&name).exists() {
            std::fs::copy(source.join(&name), target.join(&name)).unwrap();
        }
    }
    target
}

fn ensure(condition: bool, message: &str) -> Result<(), String> {
    if condition {
        Ok(())
    } else {
        Err(message.to_string())
    }
}

fn took(step: &str, started: Instant) {
    eprintln!("  {step}: {} ms", started.elapsed().as_millis());
}

fn named<'a>(items: &'a [FileItem], name: &str) -> Option<&'a FileItem> {
    items.iter().find(|item| item.name == name)
}

fn cancelled_before_start() -> tokio::sync::Notify {
    let cancel = tokio::sync::Notify::new();
    cancel.notify_one();
    cancel
}

/// Uploads a file, then downloads what Telegram stored and compares it with the original.
async fn upload_flow(
    service: &TelegramService,
    data_dir: &Path,
    channel: &ChannelEntry,
    size: usize,
) -> Result<(), String> {
    let (id, hash) = (channel.channel_id, channel.access_hash);
    let original: Vec<u8> = (0..size).map(|index| (index % 251) as u8).collect();
    let path = data_dir.join("Live Upload.pdf");
    std::fs::write(&path, &original).map_err(|error| error.to_string())?;
    let key = service.channel_keys.lock().await.get(&id).copied();
    let target = UploadTarget {
        channel_id: id,
        access_hash: hash,
        parent_id: String::new(),
        key,
    };
    let upload = |cancel| {
        upload_file(
            service,
            &target,
            &path,
            "Live Upload.pdf",
            size as u64,
            cancel,
            |_| {},
        )
    };

    let cancelled = cancelled_before_start();
    ensure(
        upload(&cancelled).await?.is_none(),
        "a cancelled upload should create nothing",
    )?;

    let started = Instant::now();
    let item = upload(&tokio::sync::Notify::new())
        .await?
        .ok_or("the upload was not cancelled")?;
    took(&format!("upload {size} bytes"), started);

    let listed = list_channel_items(service, id, hash, channel.encrypted)
        .await?
        .items;
    let uploads: Vec<_> = listed.iter().filter(|i| i.item_type == "file").collect();
    ensure(
        uploads == [&item],
        "the channel should list exactly one upload",
    )?;
    ensure(
        item.name == "Live Upload.pdf"
            && item.size == size as u64
            && item.mime_type == "application/pdf",
        "the upload should keep its name, size and type",
    )?;

    let document_id = item.document_message_id.ok_or("no document message")?;
    let message = find_message(&service.client, peer_from_cache(id, hash)?, document_id)
        .await?
        .ok_or("the document message is missing")?;
    let media = message.media().ok_or("the message has no file")?;
    let name_on_telegram = match &media {
        grammers_client::media::Media::Document(document) => {
            document.name().unwrap_or_default().to_string()
        }
        _ => return Err("the upload is not a document".to_string()),
    };
    let mut stored = Vec::new();
    let mut download = service.client.iter_download(&media);
    while let Some(chunk) = download.next().await.map_err(|error| error.to_string())? {
        stored.extend(chunk);
    }

    match (key, &item.encrypted_file_key) {
        (Some(_), Some(_)) => ensure(
            !name_on_telegram.contains("Live")
                && !stored.windows(251).any(|part| part == &original[..251]),
            "Telegram should see neither the name nor the contents",
        )?,
        (None, None) => ensure(
            name_on_telegram == "Live Upload.pdf" && stored == original,
            "a plain upload should be stored as it is",
        )?,
        _ => return Err("only encrypted channels should store a file key".to_string()),
    }
    ensure(
        fetch_file(service, &item, hash, &cancelled_before_start(), |_| {})
            .await?
            .is_none(),
        "a cancelled download should keep nothing",
    )?;
    let started = Instant::now();
    let part = fetch_file(service, &item, hash, &tokio::sync::Notify::new(), |_| {})
        .await?
        .ok_or("the download was not cancelled")?;
    took(&format!("download {size} bytes"), started);
    ensure(
        std::fs::read(&part.0).map_err(|error| error.to_string())? == original,
        "the downloaded file should match the original",
    )?;
    drop(part);

    let source = source_path(service, &item, hash)
        .await?
        .ok_or("the file is small enough to download for a thumbnail")?;
    ensure(
        std::fs::read(&source).map_err(|error| error.to_string())? == original,
        "a thumbnail should be drawn from the original contents",
    )?;
    service
        .thumbnail_sources
        .finish(&util::file_cache_dir()?, id, document_id, b"")?;
    let parts = util::file_cache_dir()?.join(util::PARTS_DIR);
    ensure(
        std::fs::read_dir(parts)
            .map_err(|error| error.to_string())?
            .count()
            == 0,
        "no unfinished downloads should stay on disk",
    )?;

    // Inside a folder in a folder: deleting the outer one must take the file with it.
    let outer = create_folder_item(service, id, hash, "Outer", "", channel.encrypted).await?;
    let inner =
        create_folder_item(service, id, hash, "Inner", &outer.id, channel.encrypted).await?;
    let nested_target = UploadTarget {
        parent_id: inner.id.clone(),
        ..target
    };
    let nested = upload_file(
        service,
        &nested_target,
        &path,
        "Nested.pdf",
        size as u64,
        &tokio::sync::Notify::new(),
        |_| {},
    )
    .await?
    .ok_or("the nested upload was not cancelled")?;

    // Moving: the file up one folder, and a folder that may not go into its own subfolder.
    let moved = move_folder_items(
        service,
        id,
        hash,
        &[nested.message_id],
        &outer.id,
        channel.encrypted,
    )
    .await?;
    let listed = list_channel_items(service, id, hash, channel.encrypted)
        .await?
        .items;
    ensure(
        moved.len() == 1
            && named(&listed, "Nested.pdf").is_some_and(|item| item.parent_id == outer.id),
        "the file should be in the outer folder after the move",
    )?;
    ensure(
        move_folder_items(
            service,
            id,
            hash,
            &[outer.message_id],
            &inner.id,
            channel.encrypted,
        )
        .await
        .is_err_and(|error| error.contains("into itself")),
        "a folder should not move into its own subfolder",
    )?;

    let mut deleted =
        delete_folder_item(service, id, hash, outer.message_id, channel.encrypted).await?;
    deleted.sort();
    let mut expected = vec![outer.id, inner.id, nested.id.clone()];
    expected.sort();
    ensure(
        deleted == expected,
        "the folder should go with its contents",
    )?;
    let nested_messages = [
        nested.message_id,
        nested.document_message_id.ok_or("no document message")?,
    ];
    for message_id in nested_messages {
        ensure(
            find_message(&service.client, peer_from_cache(id, hash)?, message_id)
                .await?
                .is_none(),
            "the nested file should be gone from Telegram",
        )?;
    }
    ensure(
        delete_folder_item(service, id, hash, nested.message_id, channel.encrypted)
            .await?
            .is_empty(),
        "deleting an item that is already gone should succeed",
    )?;
    let listed = list_channel_items(service, id, hash, channel.encrypted)
        .await?
        .items;
    ensure(
        listed.iter().any(|i| i.id == item.id) && !listed.iter().any(|i| i.id == nested.id),
        "only the folder and its contents should be deleted",
    )?;

    delete_folder_item(service, id, hash, item.message_id, channel.encrypted).await?;
    Ok(())
}

async fn channel_flow(
    service: &TelegramService,
    data_dir: &Path,
    encrypted: bool,
    created: &mut Vec<i64>,
) -> Result<(), String> {
    let kind = if encrypted { "encrypted" } else { "plain" };
    let name = format!("Dacin Test {}", &uuid::Uuid::new_v4().to_string()[..8]);
    eprintln!("{kind} channel \"{name}\":");

    let started = Instant::now();
    let channel = create_channel_entry(service, &name, encrypted).await?;
    took("create channel", started);
    created.push(channel.channel_id);
    let (id, hash) = (channel.channel_id, channel.access_hash);
    ensure(
        channel.encrypted == encrypted,
        "the new channel has the wrong encrypted flag",
    )?;

    let saved = cache::read(data_dir, id);
    ensure(
        saved.items == Some(Vec::new()),
        "a new channel should start with an empty cached listing",
    )?;
    ensure(
        saved.config.is_some() == encrypted,
        "only an encrypted channel should cache a salt",
    )?;

    let started = Instant::now();
    setup_channel(service, id, hash, encrypted).await?;
    took("open new channel (key already in memory)", started);

    let started = Instant::now();
    let docs = create_folder_item(service, id, hash, "Docs", "", encrypted).await?;
    took("create folder", started);
    let reports = create_folder_item(service, id, hash, "Reports", &docs.id, encrypted).await?;
    let cached = cache::read(data_dir, id).items.unwrap_or_default();
    ensure(
        named(&cached, "Docs").is_some() && named(&cached, "Reports").is_some(),
        "created folders should be in the cache right away",
    )?;

    let started = Instant::now();
    let listed = list_channel_items(service, id, hash, encrypted)
        .await?
        .items;
    took("list from Telegram", started);
    ensure(
        named(&listed, "Docs").is_some_and(|item| item.parent_id.is_empty()),
        "Docs should be listed at the top level",
    )?;
    ensure(
        named(&listed, "Reports").is_some_and(|item| item.parent_id == docs.id),
        "Reports should be listed inside Docs",
    )?;

    // History requests work with the saved access hash alone, without a channel lookup first.
    let key = service.channel_keys.lock().await.get(&id).copied();
    let direct = fetch_all_items(
        &service.client,
        peer_from_cache(id, hash)?,
        id,
        key.as_ref(),
    )
    .await?;
    ensure(
        direct.items.len() == listed.len(),
        "a direct listing should match",
    )?;

    if encrypted {
        // Forget the key and the cache: the salt must come from the channel and pass verification.
        service.channel_keys.lock().await.remove(&id);
        std::fs::remove_file(
            data_dir
                .join(util::ITEM_CACHE_DIR)
                .join(format!("{id}.json")),
        )
        .map_err(|error| error.to_string())?;
        let started = Instant::now();
        setup_channel(service, id, hash, encrypted).await?;
        took("open channel, salt read from Telegram", started);
        ensure(
            cache::read(data_dir, id).config.is_some(),
            "the salt read from Telegram should be cached",
        )?;

        service.channel_keys.lock().await.remove(&id);
        let started = Instant::now();
        setup_channel(service, id, hash, encrypted).await?;
        took("open channel, salt from cache", started);
        let listed = list_channel_items(service, id, hash, encrypted)
            .await?
            .items;
        ensure(
            named(&listed, "Reports").is_some(),
            "names should decrypt with the key derived from the cached salt",
        )?;

        // A tampered cached salt must be noticed and read from Telegram again.
        let mut config = cache::read(data_dir, id).config.ok_or("no cached config")?;
        let salt = std::mem::replace(&mut config.salt, crate::crypto::generate_salt()?);
        service.item_cache.save_config(data_dir, id, config)?;
        service.channel_keys.lock().await.remove(&id);
        setup_channel(service, id, hash, encrypted).await?;
        ensure(
            cache::read(data_dir, id)
                .config
                .is_some_and(|config| config.salt == salt),
            "a tampered salt should be replaced by the channel's own",
        )?;
    }

    let started = Instant::now();
    let renamed = rename_folder_item(
        service,
        id,
        hash,
        reports.message_id,
        "Q4 Reports",
        encrypted,
    )
    .await?;
    took("rename folder", started);
    ensure(
        renamed.name == "Q4 Reports" && renamed.parent_id == docs.id,
        "the renamed folder should keep its place",
    )?;
    ensure(
        named(
            &cache::read(data_dir, id).items.unwrap_or_default(),
            "Q4 Reports",
        )
        .is_some(),
        "the rename should be in the cache right away",
    )?;
    let listed = list_channel_items(service, id, hash, encrypted)
        .await?
        .items;
    ensure(
        named(&listed, "Q4 Reports").is_some() && named(&listed, "Reports").is_none(),
        "Telegram should list the new name only",
    )?;

    let started = Instant::now();
    delete_folder_item(service, id, hash, renamed.message_id, encrypted).await?;
    took("delete folder", started);
    ensure(
        named(
            &cache::read(data_dir, id).items.unwrap_or_default(),
            "Q4 Reports",
        )
        .is_none(),
        "the deleted folder should leave the cache right away",
    )?;
    let listed = list_channel_items(service, id, hash, encrypted)
        .await?
        .items;
    ensure(
        named(&listed, "Q4 Reports").is_none() && named(&listed, "Docs").is_some(),
        "Telegram should no longer list the deleted folder",
    )?;

    upload_flow(service, data_dir, &channel, 70_000).await?;
    upload_flow(service, data_dir, &channel, 11 * 1024 * 1024).await?;

    let started = Instant::now();
    let channels = list_channel_entries(service).await?;
    took("list channels from Telegram", started);
    ensure(
        channels.iter().any(|entry| {
            entry.channel_id == id && entry.name == name && entry.encrypted == encrypted
        }),
        "the channel list should include the new channel with its encrypted flag",
    )?;

    let started = Instant::now();
    delete_channel_entry(service, id).await?;
    took("delete channel", started);
    created.retain(|&created_id| created_id != id);
    ensure(
        cache::read(data_dir, id) == cache::ChannelCache::default(),
        "deleting the channel should delete its cache",
    )?;
    Ok(())
}

#[test]
#[ignore = "uses the real Telegram account saved on this Mac; run it while Dacin is closed"]
fn live_channel_and_folder_flow() {
    // All steps run as one task here, which in a debug build needs more than the 2 MB of stack a
    // test thread gets: Telegram's answers are decoded through many nested calls.
    std::thread::Builder::new()
        .stack_size(16 << 20)
        .spawn(|| {
            tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .expect("start a runtime")
                .block_on(live_flow())
        })
        .expect("start the test thread")
        .join()
        .expect("the test thread");
}

async fn live_flow() {
    dotenvy::from_path(concat!(env!("CARGO_MANIFEST_DIR"), "/../.env")).ok();
    let data_dir = copy_saved_session();
    util::set_app_data_dir_for_tests(data_dir.clone());
    let service = TelegramState::new()
        .service()
        .await
        .expect("open the saved session");

    let mut created = Vec::new();
    let mut result = channel_flow(&service, &data_dir, false, &mut created).await;
    if result.is_ok() {
        result = channel_flow(&service, &data_dir, true, &mut created).await;
    }

    for channel_id in created {
        if let Err(error) = delete_channel_entry(&service, channel_id).await {
            eprintln!("could not delete test channel {channel_id}: {error}");
        }
    }
    service.pool.quit();
    std::fs::remove_dir_all(&data_dir).ok();
    result.unwrap();
}
