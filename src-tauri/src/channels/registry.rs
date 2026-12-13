use crate::types::ChannelEntry;
use grammers_client::{tl, InvocationError};

use super::folder::list_folder_peers;

pub(crate) const CHANNEL_SUFFIX: &str = " @dacin";
const CHANNEL_NOTE: &str = "Note: Don't move the channel from folder. Also don't rename channel or change description otherwise channel will be disconnected from dacin.";

pub(crate) fn channel_title(name: &str) -> String {
    format!("{name}{CHANNEL_SUFFIX}")
}

pub(crate) fn channel_description(encrypted: bool) -> String {
    if encrypted {
        format!("[Encrypted] This channel is automatically created by Dacin app.\n{CHANNEL_NOTE}")
    } else {
        format!("This channel is automatically created by Dacin app.\n{CHANNEL_NOTE}")
    }
}

/// Detect the encrypted flag from a stored description.
fn encrypted_from_description(description: &str) -> bool {
    description.starts_with("[Encrypted]")
}

/// Whether Telegram says the channel no longer exists for this account. Any other failure, such as
/// a dropped connection or a rate limit, says nothing about the channel.
fn is_channel_gone(error: &InvocationError) -> bool {
    error.is("CHANNEL_INVALID") || error.is("CHANNEL_PRIVATE")
}

/// Whether the other channels can still be asked about after this error. They can't after a lost
/// connection, a rate limit or a session that ended.
fn concerns_one_channel(error: &InvocationError) -> bool {
    matches!(error, InvocationError::Rpc(error) if error.code != 401 && error.code != 420)
}

/// Asks Telegram for the account's channels. One that can't be read right now stays as it is in
/// `saved`.
pub(crate) async fn discover_channels(
    client: &grammers_client::Client,
    saved: &[ChannelEntry],
) -> Result<Vec<ChannelEntry>, String> {
    let peers = list_folder_peers(client).await?;

    if peers.is_empty() {
        return Ok(vec![]);
    }

    let mut channels = Vec::new();
    let mut stale_ids: Vec<i64> = Vec::new();

    for peer_input in peers {
        let (channel_id, access_hash) = match &peer_input {
            tl::enums::InputPeer::Channel(c) => (c.channel_id, c.access_hash),
            _ => continue,
        };

        // Read description via GetFullChannel to determine encrypted flag
        let full = client
            .invoke(&tl::functions::channels::GetFullChannel {
                channel: tl::enums::InputChannel::Channel(tl::types::InputChannel {
                    channel_id,
                    access_hash,
                }),
            })
            .await;

        let tl::enums::messages::ChatFull::Full(full) = match full {
            Ok(full) => full,
            Err(error) if is_channel_gone(&error) => {
                eprintln!("[registry] Channel {channel_id} is gone — removing from folder");
                stale_ids.push(channel_id);
                continue;
            }
            Err(error) if concerns_one_channel(&error) => {
                eprintln!("[registry] Could not read channel {channel_id}: {error}");
                channels.extend(saved.iter().find(|c| c.channel_id == channel_id).cloned());
                continue;
            }
            Err(error) => return Err(format!("Could not refresh your channels: {error}")),
        };

        let about = full.full_chat.about();
        let encrypted = encrypted_from_description(&about);

        // Extract name and fresh access hash from the chat
        let mut fresh_access_hash = access_hash;
        let name = full.chats.into_iter().find_map(|chat| match chat {
            tl::enums::Chat::Channel(c) if c.id == channel_id => {
                if let Some(h) = c.access_hash {
                    fresh_access_hash = h;
                }
                c.title.strip_suffix(CHANNEL_SUFFIX).map(str::to_string)
            }
            _ => None,
        });

        let Some(name) = name else {
            eprintln!("[registry] Skipping channel {channel_id}: title has no @dacin suffix");
            continue;
        };

        channels.push(ChannelEntry {
            name,
            channel_id,
            access_hash: fresh_access_hash,
            encrypted,
        });
    }

    // Purge stale entries from the folder so they don't spam on next call
    for stale_id in stale_ids {
        if let Err(e) = super::folder::remove_peer_from_folder(client, stale_id).await {
            eprintln!("[registry] Failed to remove stale channel {stale_id} from folder: {e}");
        }
    }

    channels.sort_by_key(|channel| channel.name.to_lowercase());
    Ok(channels)
}

/// Checks uniqueness against the @dacin folder peers (no full dialog scan).
pub(crate) async fn ensure_unique_name(
    client: &grammers_client::Client,
    name: &str,
    excluding_id: Option<i64>,
) -> Result<(), String> {
    let target_title = channel_title(name);
    let peers = list_folder_peers(client).await?;

    for peer_input in peers {
        let (channel_id, access_hash) = match &peer_input {
            tl::enums::InputPeer::Channel(c) => (c.channel_id, c.access_hash),
            _ => continue,
        };
        if Some(channel_id) == excluding_id {
            continue;
        }
        // Read title via GetFullChannel
        let full = client
            .invoke(&tl::functions::channels::GetFullChannel {
                channel: tl::enums::InputChannel::Channel(tl::types::InputChannel {
                    channel_id,
                    access_hash,
                }),
            })
            .await;
        if let Ok(tl::enums::messages::ChatFull::Full(full)) = full {
            let title_matches = full.chats.iter().any(|chat| {
                matches!(chat, tl::enums::Chat::Channel(c) if c.id == channel_id && c.title.eq_ignore_ascii_case(&target_title))
            });
            if title_matches {
                return Err("A channel with this name already exists".to_string());
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use grammers_client::sender::RpcError;

    fn rpc_error(code: i32, name: &str) -> InvocationError {
        InvocationError::Rpc(RpcError {
            code,
            name: name.to_string(),
            value: None,
            caused_by: None,
        })
    }

    #[test]
    fn only_telegrams_own_answer_means_a_channel_is_gone() {
        assert!(is_channel_gone(&rpc_error(400, "CHANNEL_INVALID")));
        assert!(is_channel_gone(&rpc_error(406, "CHANNEL_PRIVATE")));

        assert!(!is_channel_gone(&rpc_error(420, "FLOOD_WAIT")));
        assert!(!is_channel_gone(&rpc_error(401, "AUTH_KEY_UNREGISTERED")));
        assert!(!is_channel_gone(&rpc_error(500, "INTERNAL")));
        let disconnected = std::io::ErrorKind::ConnectionReset.into();
        assert!(!is_channel_gone(&InvocationError::Io(disconnected)));
    }

    #[test]
    fn only_an_error_about_one_channel_lets_the_refresh_go_on() {
        assert!(concerns_one_channel(&rpc_error(500, "INTERNAL")));
        assert!(concerns_one_channel(&rpc_error(-503, "TIMEOUT")));
        assert!(concerns_one_channel(&rpc_error(400, "MSG_ID_INVALID")));

        assert!(!concerns_one_channel(&rpc_error(420, "FLOOD_WAIT")));
        assert!(!concerns_one_channel(&rpc_error(
            401,
            "AUTH_KEY_UNREGISTERED"
        )));
        let disconnected = std::io::ErrorKind::ConnectionReset.into();
        assert!(!concerns_one_channel(&InvocationError::Io(disconnected)));
    }
}
