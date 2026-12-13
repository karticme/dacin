use crate::channels::telegram::peer_from_cache;
use crate::files::cache;
use crate::types::{FileItem, InnerMeta, TelegramService, TelegramState};
use grammers_client::tl;
use grammers_session::types::PeerRef;
use std::time::Duration;
use tauri::State;

// ── Private helpers ────────────────────────────────────────────────────────

#[derive(serde::Deserialize)]
struct TypeOnly {
    t: String,
}

#[derive(serde::Deserialize)]
struct EncryptedEnvelope {
    e: String,
}

pub(crate) fn meta_to_item(meta: InnerMeta, channel_id: i64, message_id: i32) -> FileItem {
    FileItem {
        id: meta.id,
        name: meta.n,
        item_type: meta.t,
        mime_type: meta.m,
        size: meta.s,
        parent_id: meta.p,
        channel_id,
        message_id,
        document_message_id: meta.d,
        created_at: meta.c,
        updated_at: meta.u,
        encrypted_file_key: meta.k,
    }
}

/// Encrypt `InnerMeta` into `{"e":"<base64>"}` string.
pub(crate) fn encrypt_meta(key: &[u8; 32], meta: &InnerMeta) -> Result<String, String> {
    let json = serde_json::to_string(meta).map_err(|e| e.to_string())?;
    let encrypted = crate::crypto::encrypt_b64(key, json.as_bytes())?;
    Ok(format!(r#"{{"e":"{encrypted}"}}"#))
}

/// Decrypt `{"e":"<base64>"}` string into `InnerMeta`.
pub(crate) fn decrypt_meta(key: &[u8; 32], envelope: &str) -> Result<InnerMeta, String> {
    let env: EncryptedEnvelope =
        serde_json::from_str(envelope).map_err(|e| format!("Not an encrypted envelope: {e}"))?;
    let plain = crate::crypto::decrypt_b64(key, &env.e)?;
    serde_json::from_slice::<InnerMeta>(&plain).map_err(|e| format!("Meta parse failed: {e}"))
}

fn is_encrypted(text: &str) -> bool {
    text.contains(r#""e":"#)
}

/// Parse a raw message text into `InnerMeta`.
/// Returns `None` for system messages (cfg/vfy) or unrecognisable text.
pub(crate) fn parse_message_text(text: &str, key: Option<&[u8; 32]>) -> Option<InnerMeta> {
    // Skip system-only messages
    if let Ok(ty) = serde_json::from_str::<TypeOnly>(text) {
        if ty.t == "cfg" || ty.t == "vfy" {
            return None;
        }
    }

    // Encrypted envelope
    if is_encrypted(text) {
        if let Some(key) = key {
            return decrypt_meta(key, text).ok();
        }
        return None; // encrypted but no key — skip
    }

    // Plain JSON InnerMeta (non-encrypted channel)
    serde_json::from_str::<InnerMeta>(text).ok()
}

/// Robustly resolves a channel PeerRef with retry on dropped connections.
/// Invoking GetFullChannel primes the MTProto session cache so subsequent calls
/// like iter_messages succeed without CHANNEL_INVALID.
pub(crate) async fn resolve_channel_peer(
    client: &grammers_client::Client,
    channel_id: i64,
    access_hash: i64,
) -> Result<PeerRef, String> {
    for attempt in 0..3 {
        let full = client
            .invoke(&tl::functions::channels::GetFullChannel {
                channel: tl::enums::InputChannel::Channel(tl::types::InputChannel {
                    channel_id,
                    access_hash,
                }),
            })
            .await;

        match full {
            Ok(tl::enums::messages::ChatFull::Full(full)) => {
                for chat in full.chats {
                    if let tl::enums::Chat::Channel(ch) = chat {
                        if ch.id == channel_id {
                            let fresh_hash = ch.access_hash.unwrap_or(access_hash);
                            return peer_from_cache(channel_id, fresh_hash);
                        }
                    }
                }
                return peer_from_cache(channel_id, access_hash);
            }
            Err(e) => {
                let err_str = e.to_string();
                if attempt < 2
                    && (err_str.contains("dropped")
                        || err_str.contains("cancelled")
                        || err_str.contains("reset"))
                {
                    tokio::time::sleep(Duration::from_millis(250 * (attempt + 1))).await;
                    continue;
                }
            }
        }
    }

    // Fallback: locate peer from active user dialogs
    crate::channels::telegram::find_peer_by_id(client, channel_id).await
}

/// A channel's items, plus how many more it holds that could not be decrypted.
#[derive(Debug, Default, serde::Serialize)]
pub(crate) struct Listing {
    pub items: Vec<FileItem>,
    pub unreadable: usize,
}

impl Listing {
    fn add(&mut self, text: &str, key: Option<&[u8; 32]>, channel_id: i64, message_id: i32) {
        match parse_message_text(text, key) {
            Some(meta) => self.items.push(meta_to_item(meta, channel_id, message_id)),
            None if is_encrypted(text) => self.unreadable += 1,
            None => {}
        }
    }
}

/// Iterate all messages in a channel and collect every valid `FileItem`.
pub(crate) async fn fetch_all_items(
    client: &grammers_client::Client,
    peer: PeerRef,
    channel_id: i64,
    key: Option<&[u8; 32]>,
) -> Result<Listing, String> {
    for attempt in 0..3 {
        let mut listing = Listing::default();
        let mut messages = client.iter_messages(peer);
        let mut retry = false;

        loop {
            match messages.next().await {
                Ok(Some(msg)) => listing.add(msg.text(), key, channel_id, msg.id()),
                Ok(None) => break,
                Err(e) => {
                    let err_str = e.to_string();
                    if attempt < 2
                        && (err_str.contains("dropped")
                            || err_str.contains("cancelled")
                            || err_str.contains("reset"))
                    {
                        retry = true;
                        tokio::time::sleep(Duration::from_millis(250 * (attempt + 1))).await;
                        break;
                    } else {
                        return Err(err_str);
                    }
                }
            }
        }

        if !retry {
            return Ok(listing);
        }
    }

    Err("Failed to load channel messages".to_string())
}

// ── Channel access ─────────────────────────────────────────────────────────

/// Message ids searched first for an encrypted channel's config: Dacin writes it right after
/// creating the channel, so it is among the oldest messages.
const CONFIG_MESSAGE_IDS: std::ops::RangeInclusive<i32> = 1..=20;
/// How many times a listing is fetched when the channel keeps changing while it loads.
const LISTING_ATTEMPTS: usize = 3;
const KEY_MISMATCH: &str =
    "This channel was encrypted for a different phone number, so Dacin can't read it.";

/// An encrypted channel's salt and the value that proves a derived key is right.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub(crate) struct ChannelConfig {
    pub salt: String,
    pub verification: Option<String>,
}

#[derive(serde::Deserialize)]
#[serde(tag = "t")]
enum SystemMessage {
    #[serde(rename = "cfg")]
    Config { s: String },
    #[serde(rename = "vfy")]
    Verification { d: String },
}

/// Finds an encrypted channel's config among message texts, keeping the first of each kind.
pub(crate) fn channel_config<'a>(
    texts: impl IntoIterator<Item = &'a str>,
) -> Option<ChannelConfig> {
    let mut salt = None;
    let mut verification = None;
    for text in texts {
        match serde_json::from_str::<SystemMessage>(text) {
            Ok(SystemMessage::Config { s }) if salt.is_none() => salt = Some(s),
            Ok(SystemMessage::Verification { d }) if verification.is_none() => {
                verification = Some(d);
            }
            _ => {}
        }
    }
    salt.map(|salt| ChannelConfig { salt, verification })
}

/// Whether `key` decrypts the channel's verification value.
pub(crate) fn key_matches(key: &[u8; 32], verification: &str) -> bool {
    crate::crypto::decrypt_b64(key, verification)
        .is_ok_and(|plain| plain == crate::util::VERIFICATION_PLAINTEXT.as_bytes())
}

/// The key for a cached config, or `None` when the config can't prove that key is right.
fn verified_key(phone: &str, config: &ChannelConfig) -> Option<[u8; 32]> {
    let key = crate::crypto::derive_key(phone, &config.salt).ok()?;
    key_matches(&key, config.verification.as_deref()?).then_some(key)
}

/// Whether Telegram rejected the channel's saved access hash.
pub(crate) fn is_invalid_channel(error: &str) -> bool {
    error.contains("CHANNEL_INVALID")
}

/// Runs `request` with the channel's saved access hash, which needs no extra round trip. When
/// Telegram rejects that hash, looks the channel up again and retries once.
pub(crate) async fn with_channel_peer<T, F, Fut>(
    client: &grammers_client::Client,
    channel_id: i64,
    access_hash: i64,
    request: F,
) -> Result<T, String>
where
    F: Fn(PeerRef) -> Fut,
    Fut: std::future::Future<Output = Result<T, String>>,
{
    match request(peer_from_cache(channel_id, access_hash)?).await {
        Err(error) if is_invalid_channel(&error) => {
            request(resolve_channel_peer(client, channel_id, access_hash).await?).await
        }
        result => result,
    }
}

/// Reads an encrypted channel's config from its first messages, or from its whole history if
/// it isn't there.
async fn find_channel_config(
    client: &grammers_client::Client,
    peer: PeerRef,
) -> Result<ChannelConfig, String> {
    let ids: Vec<i32> = CONFIG_MESSAGE_IDS.collect();
    let first = client
        .get_messages_by_id(peer, &ids)
        .await
        .map_err(|error| error.to_string())?;
    if let Some(config) = channel_config(first.iter().flatten().map(|message| message.text())) {
        return Ok(config);
    }

    let mut texts = Vec::new();
    let mut messages = client.iter_messages(peer);
    while let Some(message) = messages.next().await.map_err(|error| error.to_string())? {
        texts.push(message.text().to_string());
    }
    channel_config(texts.iter().map(String::as_str)).ok_or_else(|| {
        "Channel is missing a configuration message — cannot derive encryption key".to_string()
    })
}

/// Derives and keeps an encrypted channel's metadata key; plain channels need none. Uses the
/// cached config when it passes verification, so no Telegram request is needed.
pub(crate) async fn setup_channel(
    service: &TelegramService,
    channel_id: i64,
    access_hash: i64,
    encrypted: bool,
) -> Result<(), String> {
    if !encrypted || service.channel_keys.lock().await.contains_key(&channel_id) {
        return Ok(());
    }
    let data_dir = crate::util::app_data_dir()?;
    let phone = service.phone().await?;

    if let Some(key) = cache::read(&data_dir, channel_id)
        .config
        .and_then(|config| verified_key(&phone, &config))
    {
        service.channel_keys.lock().await.insert(channel_id, key);
        return Ok(());
    }

    let config = with_channel_peer(&service.client, channel_id, access_hash, |peer| {
        find_channel_config(&service.client, peer)
    })
    .await?;
    let key = crate::crypto::derive_key(&phone, &config.salt)
        .map_err(|error| format!("Key derivation failed: {error}"))?;
    if config
        .verification
        .as_deref()
        .is_some_and(|verification| !key_matches(&key, verification))
    {
        return Err(KEY_MISMATCH.to_string());
    }
    if let Err(error) = service
        .item_cache
        .save_config(&data_dir, channel_id, config)
    {
        eprintln!("[cache] could not save the config of channel {channel_id}: {error}");
    }
    service.channel_keys.lock().await.insert(channel_id, key);
    Ok(())
}

/// Lists every file and folder in a channel from Telegram and saves the listing to the cache.
/// A listing that raced with a change made in Dacin is fetched again rather than cached.
pub(crate) async fn list_channel_items(
    service: &TelegramService,
    channel_id: i64,
    access_hash: i64,
    encrypted: bool,
) -> Result<Listing, String> {
    // Copied out so the key map isn't locked during the network calls below.
    let key = if encrypted {
        Some(
            *service
                .channel_keys
                .lock()
                .await
                .get(&channel_id)
                .ok_or("Channel storage not set up — call setup_storage first")?,
        )
    } else {
        None
    };
    let data_dir = crate::util::app_data_dir()?;

    let mut listing = Listing::default();
    for _ in 0..LISTING_ATTEMPTS {
        let revision = service.item_cache.revision(channel_id);
        listing = with_channel_peer(&service.client, channel_id, access_hash, |peer| {
            fetch_all_items(&service.client, peer, channel_id, key.as_ref())
        })
        .await?;
        match service
            .item_cache
            .save_listing(&data_dir, channel_id, revision, &listing.items)
        {
            Ok(true) => return Ok(listing),
            Ok(false) => continue,
            Err(error) => {
                eprintln!("[cache] could not save the listing of channel {channel_id}: {error}");
                return Ok(listing);
            }
        }
    }
    // Still changing after several tries: show the newest listing without caching it.
    Ok(listing)
}

// ── Tauri commands ─────────────────────────────────────────────────────────

#[tauri::command]
pub(crate) async fn setup_storage(
    channel_id: i64,
    access_hash: i64,
    encrypted: bool,
    state: State<'_, TelegramState>,
) -> Result<(), String> {
    setup_channel(&*state.service().await?, channel_id, access_hash, encrypted).await
}

#[tauri::command]
pub(crate) async fn list_files(
    channel_id: i64,
    access_hash: i64,
    encrypted: bool,
    state: State<'_, TelegramState>,
) -> Result<Listing, String> {
    list_channel_items(&*state.service().await?, channel_id, access_hash, encrypted).await
}

/// The channel's items as last saved on this device, or `None` if it was never listed here.
#[tauri::command]
pub(crate) fn get_cached_files(channel_id: i64) -> Result<Option<Vec<FileItem>>, String> {
    Ok(cache::read(&crate::util::app_data_dir()?, channel_id).items)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SALT: &str = "AAECAwQFBgcICQoLDA0ODw==";

    fn verification(key: &[u8; 32]) -> String {
        crate::crypto::encrypt_b64(key, crate::util::VERIFICATION_PLAINTEXT.as_bytes()).unwrap()
    }

    #[test]
    fn finds_the_salt_and_verification_among_the_first_messages() {
        let key = crate::crypto::derive_key("+911234567890", SALT).unwrap();
        let cfg = serde_json::json!({ "t": "cfg", "s": SALT }).to_string();
        let vfy = serde_json::json!({ "t": "vfy", "d": verification(&key) }).to_string();

        let config = channel_config(["", cfg.as_str(), vfy.as_str()]).unwrap();

        assert_eq!(config.salt, SALT);
        assert!(key_matches(&key, config.verification.as_deref().unwrap()));
    }

    #[test]
    fn a_channel_without_a_config_message_has_no_config() {
        let folder =
            r#"{"id":"1","n":"Docs","t":"folder","m":"folder","s":0,"p":"","c":"","u":""}"#;
        assert_eq!(channel_config(["", folder]), None);
    }

    #[test]
    fn a_config_without_a_verification_message_still_has_its_salt() {
        let cfg = serde_json::json!({ "t": "cfg", "s": SALT }).to_string();
        let config = channel_config([cfg.as_str()]).unwrap();
        assert_eq!(config.salt, SALT);
        assert_eq!(config.verification, None);
    }

    #[test]
    fn a_key_from_another_phone_number_does_not_match() {
        let key = crate::crypto::derive_key("+911234567890", SALT).unwrap();
        let other = crate::crypto::derive_key("+919999999999", SALT).unwrap();
        assert!(!key_matches(&other, &verification(&key)));
    }

    #[test]
    fn a_cached_config_is_used_only_when_its_key_passes_verification() {
        let phone = "+911234567890";
        let key = crate::crypto::derive_key(phone, SALT).unwrap();
        let config = |salt: &str, verification: Option<String>| ChannelConfig {
            salt: salt.to_string(),
            verification,
        };

        assert_eq!(
            verified_key(phone, &config(SALT, Some(verification(&key)))),
            Some(key)
        );
        let other_salt = "Dw4NDAsKCQgHBgUEAwIBAA==";
        assert_eq!(
            verified_key(phone, &config(other_salt, Some(verification(&key)))),
            None
        );
        assert_eq!(
            verified_key(phone, &config("not base64!", Some(verification(&key)))),
            None
        );
        assert_eq!(verified_key(phone, &config(SALT, None)), None);
    }

    #[test]
    fn a_listing_counts_items_it_cannot_decrypt() {
        let key = [1; 32];
        let meta: InnerMeta = serde_json::from_str(
            r#"{"id":"1","n":"Docs","t":"folder","m":"folder","s":0,"p":"","c":"","u":""}"#,
        )
        .unwrap();
        let cfg = serde_json::json!({ "t": "cfg", "s": SALT }).to_string();
        let vfy = serde_json::json!({ "t": "vfy", "d": verification(&key) }).to_string();

        let mut listing = Listing::default();
        for text in [
            encrypt_meta(&key, &meta).unwrap(),
            encrypt_meta(&[2; 32], &meta).unwrap(),
            cfg,
            vfy,
            "a note posted by hand".to_string(),
            String::new(),
        ] {
            listing.add(&text, Some(&key), 7, 1);
        }

        assert_eq!(listing.items.len(), 1);
        assert_eq!(listing.unreadable, 1);
    }

    #[test]
    fn recognises_a_rejected_access_hash() {
        assert!(is_invalid_channel(
            "rpc error 400: CHANNEL_INVALID caused by messages.getHistory"
        ));
        assert!(!is_invalid_channel(
            "rpc error 420: FLOOD_WAIT_3 caused by messages.getHistory"
        ));
    }
}
