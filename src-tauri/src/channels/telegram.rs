use grammers_client::media::Uploaded;
use grammers_client::tl;
use grammers_session::types::{PeerAuth, PeerId, PeerRef};

use super::folder::{add_peer_to_folder, remove_peer_from_folder};
use super::registry::{channel_description, channel_title};
use crate::files::storage::ChannelConfig;

/// Reconstruct a `PeerRef` from cached channel_id + access_hash.
/// This avoids a full dialog-list scan entirely.
pub(crate) fn peer_from_cache(channel_id: i64, access_hash: i64) -> Result<PeerRef, String> {
    let id =
        PeerId::channel(channel_id).ok_or_else(|| format!("Invalid channel id: {channel_id}"))?;
    let auth = PeerAuth::from_hash(access_hash);
    Ok(PeerRef { id, auth })
}

/// Bare Telegram id of a channel reference.
pub(crate) fn channel_bare_id(peer: &PeerRef) -> Result<i64, String> {
    peer.id
        .bare_id()
        .ok_or_else(|| "Telegram channel reference has no id".to_string())
}

pub(crate) async fn find_peer_by_id(
    client: &grammers_client::Client,
    id: i64,
) -> Result<PeerRef, String> {
    let mut dialogs = client.iter_dialogs();
    while let Some(dialog) = dialogs.next().await.map_err(|error| error.to_string())? {
        if let Some(peer) = dialog
            .peer
            .to_ref()
            .await
            .map_err(|error| error.to_string())?
        {
            if peer.id.bare_id() == Some(id) {
                return Ok(peer);
            }
        }
    }
    Err("Channel is no longer available in Telegram".to_string())
}

async fn find_peer_by_title(
    client: &grammers_client::Client,
    title: &str,
) -> Result<PeerRef, String> {
    let mut dialogs = client.iter_dialogs();
    while let Some(dialog) = dialogs.next().await.map_err(|error| error.to_string())? {
        if dialog.peer.name() == Some(title) {
            return dialog
                .peer
                .to_ref()
                .await
                .map_err(|error| error.to_string())?
                .ok_or_else(|| "Could not resolve Telegram channel".to_string());
        }
    }
    Err(format!("Channel '{title}' was not found"))
}

async fn set_profile_image(client: &grammers_client::Client, peer: &PeerRef) -> Result<(), String> {
    let image = include_bytes!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../public/channel-image.png"
    ));
    let path = std::env::temp_dir().join(format!("dacin-channel-{}.png", uuid::Uuid::new_v4()));
    std::fs::write(&path, image)
        .map_err(|error| format!("Could not prepare channel image: {error}"))?;
    let uploaded: Uploaded = client
        .upload_file(&path)
        .await
        .map_err(|error| error.to_string())?;
    let _ = std::fs::remove_file(&path);
    client
        .invoke(&tl::functions::channels::EditPhoto {
            channel: peer.into(),
            photo: tl::enums::InputChatPhoto::InputChatUploadedPhoto(
                tl::types::InputChatUploadedPhoto {
                    file: Some(uploaded.raw),
                    video: None,
                    video_start_ts: None,
                    video_emoji_markup: None,
                },
            ),
        })
        .await
        .map_err(|error| format!("Could not set channel image: {error}"))?;
    Ok(())
}

/// A channel Dacin just created, with its config and metadata key when it's encrypted.
pub(crate) struct CreatedChannel {
    pub peer: PeerRef,
    pub encryption: Option<(ChannelConfig, [u8; 32])>,
}

pub(crate) async fn create_private_channel(
    client: &grammers_client::Client,
    phone: &str,
    name: &str,
    encrypted: bool,
) -> Result<CreatedChannel, String> {
    let title = channel_title(name);
    let updates = client
        .invoke(&tl::functions::channels::CreateChannel {
            broadcast: true,
            megagroup: false,
            for_import: false,
            forum: false,
            title: title.clone(),
            about: channel_description(encrypted),
            geo_point: None,
            address: None,
            ttl_period: None,
        })
        .await
        .map_err(|error| format!("Could not create channel: {error}"))?;

    let peer = match updates {
        tl::enums::Updates::Updates(u) => u.chats.into_iter().find_map(|chat| match chat {
            tl::enums::Chat::Channel(c) => {
                let id = grammers_session::types::PeerId::channel(c.id)?;
                let auth = grammers_session::types::PeerAuth::from_hash(c.access_hash?);
                Some(grammers_session::types::PeerRef { id, auth })
            }
            _ => None,
        }),
        tl::enums::Updates::Combined(u) => u.chats.into_iter().find_map(|chat| match chat {
            tl::enums::Chat::Channel(c) => {
                let id = grammers_session::types::PeerId::channel(c.id)?;
                let auth = grammers_session::types::PeerAuth::from_hash(c.access_hash?);
                Some(grammers_session::types::PeerRef { id, auth })
            }
            _ => None,
        }),
        _ => None,
    };

    let peer = match peer {
        Some(p) => p,
        None => find_peer_by_title(client, &title).await?,
    };

    let input = tl::enums::InputPeer::from(&peer);

    // Prepare crypto messages upfront (CPU-only, no I/O)
    let encryption = if encrypted {
        let salt = crate::crypto::generate_salt()?;
        let metadata_key = crate::crypto::derive_key(phone, &salt)?;
        let verification = crate::crypto::encrypt_b64(
            &metadata_key,
            crate::util::VERIFICATION_PLAINTEXT.as_bytes(),
        )?;
        let config = ChannelConfig {
            salt,
            verification: Some(verification),
        };
        Some((config, metadata_key))
    } else {
        None
    };

    // Run image upload and forwarding toggle concurrently
    let img_fut = set_profile_image(client, &peer);
    let fwd_req = tl::functions::messages::ToggleNoForwards {
        peer: input,
        enabled: true,
        request_msg_id: None,
    };
    let fwd_fut = client.invoke(&fwd_req);
    let (img_res, fwd_res) = tokio::join!(img_fut, fwd_fut);
    if let Err(error) = img_res {
        eprintln!("[channels] channel image was not set: {error}");
    }
    if let Err(error) = fwd_res {
        eprintln!("[channels] could not disable forwarding: {error}");
    }

    // Add to @dacin folder (non-fatal if it fails)
    if let Err(error) = add_peer_to_folder(client, &peer).await {
        eprintln!("[channels] could not add channel to @dacin folder: {error}");
    }

    // Send crypto messages sequentially (order matters: cfg before vfy)
    if let Some((config, _)) = &encryption {
        let cfg_msg = serde_json::json!({"t": "cfg", "s": config.salt}).to_string();
        let vfy_msg = serde_json::json!({"t": "vfy", "d": config.verification}).to_string();
        client
            .send_message(peer, cfg_msg)
            .await
            .map_err(|error| format!("Failed to send config message: {error}"))?;
        client
            .send_message(peer, vfy_msg)
            .await
            .map_err(|error| format!("Failed to send verification message: {error}"))?;
    }

    Ok(CreatedChannel { peer, encryption })
}

pub(crate) async fn rename_telegram_channel(
    client: &grammers_client::Client,
    peer: &PeerRef,
    name: &str,
    encrypted: bool,
) -> Result<(), String> {
    let title_req = tl::functions::channels::EditTitle {
        channel: peer.into(),
        title: channel_title(name),
    };
    let about_req = tl::functions::messages::EditChatAbout {
        peer: peer.into(),
        about: channel_description(encrypted),
    };
    let title_fut = client.invoke(&title_req);
    let about_fut = client.invoke(&about_req);
    let (title_res, about_res) = tokio::join!(title_fut, about_fut);
    title_res.map_err(|error| format!("Could not rename channel: {error}"))?;
    about_res.map_err(|error| format!("Could not update channel description: {error}"))?;
    Ok(())
}

pub(crate) async fn delete_telegram_channel(
    client: &grammers_client::Client,
    peer: &PeerRef,
) -> Result<(), String> {
    let channel_id = channel_bare_id(peer)?;

    // Remove from @dacin folder first (non-fatal)
    if let Err(error) = remove_peer_from_folder(client, channel_id).await {
        eprintln!("[channels] could not remove channel {channel_id} from @dacin folder: {error}");
    }

    client
        .invoke(&tl::functions::channels::DeleteChannel {
            channel: peer.into(),
        })
        .await
        .map_err(|error| format!("Could not delete channel: {error}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use grammers_session::types::PeerKind;

    #[test]
    fn a_cached_channel_becomes_a_channel_reference_with_its_access_hash() {
        let peer = peer_from_cache(1_234_567_890, -42).unwrap();
        assert_eq!(peer.id.kind(), PeerKind::Channel);
        assert_eq!(channel_bare_id(&peer), Ok(1_234_567_890));
        assert_eq!(peer.auth.hash(), -42);
    }

    #[test]
    fn the_first_and_last_ids_of_telegrams_channel_ranges_are_accepted() {
        // Channels and supergroups, then monoforums (https://core.telegram.org/api/bots/ids).
        for id in [1, 997_852_516_352, 1_002_147_483_649, 3_000_000_000_000] {
            let peer = peer_from_cache(id, 7).unwrap();
            assert_eq!(channel_bare_id(&peer), Ok(id));
        }
    }

    #[test]
    fn a_cached_id_outside_telegrams_channel_ranges_is_refused() {
        for id in [0, -1, 997_852_516_353, 1_002_147_483_648, 3_000_000_000_001] {
            assert_eq!(
                peer_from_cache(id, 7).map(|peer| peer.id),
                Err(format!("Invalid channel id: {id}"))
            );
        }
    }

    #[test]
    fn a_reference_without_an_id_has_no_channel_id() {
        let peer = PeerRef {
            id: PeerId::self_user(),
            auth: PeerAuth::default(),
        };
        assert_eq!(
            channel_bare_id(&peer),
            Err("Telegram channel reference has no id".to_string())
        );
    }
}
