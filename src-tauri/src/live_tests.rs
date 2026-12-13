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
use crate::files::commands::{create_folder_item, delete_folder_item, rename_folder_item};
use crate::files::storage::{fetch_all_items, list_channel_items, setup_channel};
use crate::types::{FileItem, TelegramService, TelegramState};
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
    delete_folder_item(service, id, hash, renamed.message_id).await?;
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

#[tokio::test]
#[ignore = "uses the real Telegram account saved on this Mac; run it while Dacin is closed"]
async fn live_channel_and_folder_flow() {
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
