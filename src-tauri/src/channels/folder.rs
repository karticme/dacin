use grammers_client::tl;
use grammers_session::types::PeerRef;

use super::telegram::channel_bare_id;

const DACIN_FOLDER_TITLE: &str = "@dacin";

fn make_title(text: &str) -> tl::enums::TextWithEntities {
    tl::enums::TextWithEntities::Entities(tl::types::TextWithEntities {
        text: text.to_string(),
        entities: vec![],
    })
}

fn filter_title_text(filter: &tl::enums::DialogFilter) -> Option<String> {
    match filter {
        tl::enums::DialogFilter::Filter(f) => {
            let tl::enums::TextWithEntities::Entities(t) = &f.title;
            Some(t.text.clone())
        }
        tl::enums::DialogFilter::Chatlist(f) => {
            let tl::enums::TextWithEntities::Entities(t) = &f.title;
            Some(t.text.clone())
        }
        tl::enums::DialogFilter::Default => None,
    }
}

fn filter_id(filter: &tl::enums::DialogFilter) -> Option<i32> {
    match filter {
        tl::enums::DialogFilter::Filter(f) => Some(f.id),
        tl::enums::DialogFilter::Chatlist(f) => Some(f.id),
        tl::enums::DialogFilter::Default => None,
    }
}

fn filter_include_peers(filter: &tl::enums::DialogFilter) -> Vec<tl::enums::InputPeer> {
    match filter {
        tl::enums::DialogFilter::Filter(f) => f.include_peers.clone(),
        tl::enums::DialogFilter::Chatlist(f) => f.include_peers.clone(),
        tl::enums::DialogFilter::Default => vec![],
    }
}

fn peer_channel_id(peer: &tl::enums::InputPeer) -> Option<i64> {
    match peer {
        tl::enums::InputPeer::Channel(c) => Some(c.channel_id),
        _ => None,
    }
}

async fn get_all_filters(
    client: &grammers_client::Client,
) -> Result<Vec<tl::enums::DialogFilter>, String> {
    let result = client
        .invoke(&tl::functions::messages::GetDialogFilters {})
        .await
        .map_err(|e| format!("Failed to get dialog filters: {e}"))?;
    let tl::enums::messages::DialogFilters::Filters(f) = result;
    Ok(f.filters)
}

fn empty_dacin_filter(id: i32) -> tl::enums::DialogFilter {
    tl::enums::DialogFilter::Filter(tl::types::DialogFilter {
        contacts: false,
        non_contacts: false,
        groups: false,
        broadcasts: false,
        bots: false,
        exclude_muted: false,
        exclude_read: false,
        exclude_archived: false,
        title_noanimate: false,
        id,
        title: make_title(DACIN_FOLDER_TITLE),
        emoticon: None,
        color: None,
        pinned_peers: vec![],
        include_peers: vec![],
        exclude_peers: vec![],
    })
}

/// Adds `peer` to the @dacin folder's include_peers (creates folder if needed; idempotent).
pub(crate) async fn add_peer_to_folder(
    client: &grammers_client::Client,
    peer: &PeerRef,
) -> Result<(), String> {
    let mut filters = get_all_filters(client).await?;

    let channel_id = channel_bare_id(peer)?;
    let input_peer = tl::enums::InputPeer::from(peer);

    let dacin_idx = filters
        .iter()
        .position(|f| filter_title_text(f).as_deref() == Some(DACIN_FOLDER_TITLE));

    let folder_id = match dacin_idx {
        Some(idx) => {
            // Already exists — skip if peer is already in it
            if filter_include_peers(&filters[idx])
                .iter()
                .any(|p| peer_channel_id(p) == Some(channel_id))
            {
                return Ok(());
            }
            let id = filter_id(&filters[idx]).unwrap();
            if let tl::enums::DialogFilter::Filter(ref mut f) = filters[idx] {
                f.include_peers.push(input_peer);
                let updated = filters[idx].clone();
                client
                    .invoke(&tl::functions::messages::UpdateDialogFilter {
                        id,
                        filter: Some(updated),
                    })
                    .await
                    .map_err(|e| format!("Failed to update @dacin folder: {e}"))?;
            }
            id
        }
        None => {
            let used_ids: Vec<i32> = filters.iter().filter_map(filter_id).collect();
            let new_id = (2i32..=255)
                .find(|id| !used_ids.contains(id))
                .ok_or_else(|| "No available folder ID slot".to_string())?;

            let mut new_filter = empty_dacin_filter(new_id);
            if let tl::enums::DialogFilter::Filter(ref mut f) = new_filter {
                f.include_peers.push(input_peer);
            }

            client
                .invoke(&tl::functions::messages::UpdateDialogFilter {
                    id: new_id,
                    filter: Some(new_filter),
                })
                .await
                .map_err(|e| format!("Failed to create @dacin folder: {e}"))?;

            eprintln!("[folder] Created @dacin folder with id={new_id}");
            new_id
        }
    };

    eprintln!("[folder] Added channel {channel_id} to folder {folder_id}");
    Ok(())
}

/// Removes a channel from the @dacin folder's include_peers.
pub(crate) async fn remove_peer_from_folder(
    client: &grammers_client::Client,
    channel_id: i64,
) -> Result<(), String> {
    let mut filters = get_all_filters(client).await?;

    let dacin_idx = filters
        .iter()
        .position(|f| filter_title_text(f).as_deref() == Some(DACIN_FOLDER_TITLE));

    let Some(idx) = dacin_idx else {
        return Ok(());
    };

    let folder_id = filter_id(&filters[idx]).unwrap();

    if let tl::enums::DialogFilter::Filter(ref mut f) = filters[idx] {
        let before = f.include_peers.len();
        f.include_peers
            .retain(|p| peer_channel_id(p) != Some(channel_id));
        if f.include_peers.len() == before {
            return Ok(());
        }
        let updated = filters[idx].clone();
        client
            .invoke(&tl::functions::messages::UpdateDialogFilter {
                id: folder_id,
                filter: Some(updated),
            })
            .await
            .map_err(|e| format!("Failed to update @dacin folder: {e}"))?;
    }

    eprintln!("[folder] Removed channel {channel_id} from folder {folder_id}");
    Ok(())
}

/// Returns the list of channel peers stored in the @dacin folder.
/// Returns an empty vec if the folder doesn't exist yet.
pub(crate) async fn list_folder_peers(
    client: &grammers_client::Client,
) -> Result<Vec<tl::enums::InputPeer>, String> {
    let filters = get_all_filters(client).await?;
    for filter in &filters {
        if filter_title_text(filter).as_deref() == Some(DACIN_FOLDER_TITLE) {
            return Ok(filter_include_peers(filter));
        }
    }
    Ok(vec![])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::channels::telegram::peer_from_cache;

    fn channel(channel_id: i64) -> tl::enums::InputPeer {
        tl::enums::InputPeer::Channel(tl::types::InputPeerChannel {
            channel_id,
            access_hash: 99,
        })
    }

    fn folder(
        id: i32,
        title: &str,
        include_peers: Vec<tl::enums::InputPeer>,
    ) -> tl::enums::DialogFilter {
        let tl::enums::DialogFilter::Filter(mut f) = empty_dacin_filter(id) else {
            unreachable!()
        };
        f.title = make_title(title);
        f.include_peers = include_peers;
        tl::enums::DialogFilter::Filter(f)
    }

    fn shared_folder(
        id: i32,
        title: &str,
        include_peers: Vec<tl::enums::InputPeer>,
    ) -> tl::enums::DialogFilter {
        tl::enums::DialogFilter::Chatlist(tl::types::DialogFilterChatlist {
            has_my_invites: false,
            title_noanimate: false,
            id,
            title: make_title(title),
            emoticon: None,
            color: None,
            pinned_peers: vec![],
            include_peers,
        })
    }

    #[test]
    fn a_folder_title_is_plain_text() {
        let tl::enums::TextWithEntities::Entities(title) = make_title("@dacin");
        assert_eq!(title.text, "@dacin");
        assert!(title.entities.is_empty());
    }

    #[test]
    fn a_new_dacin_folder_shows_only_the_channels_added_to_it() {
        let filter = empty_dacin_filter(7);
        assert_eq!(filter_id(&filter), Some(7));
        assert_eq!(filter_title_text(&filter).as_deref(), Some("@dacin"));
        let tl::enums::DialogFilter::Filter(f) = filter else {
            panic!("the @dacin folder is a plain folder");
        };
        // Any of these would pull chats into the folder that Dacin never added.
        assert_eq!(
            [f.contacts, f.non_contacts, f.groups, f.broadcasts, f.bots],
            [false; 5]
        );
        assert_eq!(
            [f.exclude_muted, f.exclude_read, f.exclude_archived],
            [false; 3]
        );
        assert!(f.pinned_peers.is_empty());
        assert!(f.include_peers.is_empty());
        assert!(f.exclude_peers.is_empty());
    }

    #[test]
    fn title_id_and_channels_are_read_from_plain_and_shared_folders() {
        for filter in [
            folder(4, "Work", vec![channel(1), channel(2)]),
            shared_folder(4, "Work", vec![channel(1), channel(2)]),
        ] {
            assert_eq!(filter_title_text(&filter).as_deref(), Some("Work"));
            assert_eq!(filter_id(&filter), Some(4));
            assert_eq!(filter_include_peers(&filter), vec![channel(1), channel(2)]);
        }
    }

    #[test]
    fn the_all_chats_folder_has_no_title_id_or_channels() {
        let filter = tl::enums::DialogFilter::Default;
        assert_eq!(filter_title_text(&filter), None);
        assert_eq!(filter_id(&filter), None);
        assert!(filter_include_peers(&filter).is_empty());
    }

    #[test]
    fn only_a_channel_peer_has_a_channel_id() {
        assert_eq!(peer_channel_id(&channel(42)), Some(42));
        for peer in [
            tl::enums::InputPeer::Empty,
            tl::enums::InputPeer::PeerSelf,
            tl::enums::InputPeer::Chat(tl::types::InputPeerChat { chat_id: 42 }),
            tl::enums::InputPeer::User(tl::types::InputPeerUser {
                user_id: 42,
                access_hash: 99,
            }),
        ] {
            assert_eq!(peer_channel_id(&peer), None, "{peer:?}");
        }
    }

    #[test]
    fn a_cached_channel_is_found_in_the_folder_by_its_id() {
        let peer = peer_from_cache(1_234_567_890, -5).unwrap();
        let added = tl::enums::InputPeer::from(&peer);
        assert_eq!(peer_channel_id(&added), Some(1_234_567_890));
        assert_eq!(
            peer_channel_id(&added),
            Some(channel_bare_id(&peer).unwrap())
        );
    }
}
