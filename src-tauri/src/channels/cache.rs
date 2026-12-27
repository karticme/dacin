use crate::types::ChannelEntry;
use crate::util;
use std::path::PathBuf;

fn channel_cache_path() -> Result<PathBuf, String> {
    let data_dir = util::app_data_dir()?;
    std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    Ok(data_dir.join(util::CHANNEL_CACHE_FILE))
}

pub(crate) fn read_channel_cache() -> Result<Vec<ChannelEntry>, String> {
    let path = channel_cache_path()?;
    if !path.exists() {
        return Ok(Vec::new());
    }
    let data = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    serde_json::from_str(&data).map_err(|e| e.to_string())
}

pub(crate) fn write_channel_cache(entries: &[ChannelEntry]) -> Result<(), String> {
    let data = serde_json::to_vec(entries).map_err(|e| e.to_string())?;
    util::write_atomic(&channel_cache_path()?, &data)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};

    /// The channel cache sits in the app's one data directory, so these tests point it at a
    /// temporary folder once and take turns with it, each starting from a folder that doesn't exist.
    fn empty_data_dir() -> MutexGuard<'static, PathBuf> {
        static DIR: OnceLock<Mutex<PathBuf>> = OnceLock::new();
        let dir = DIR
            .get_or_init(|| {
                let dir = std::env::temp_dir()
                    .join(format!("dacin-test-channel-cache-{}", uuid::Uuid::new_v4()));
                util::set_app_data_dir_for_tests(dir.clone());
                Mutex::new(dir)
            })
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        util::remove_dir(&dir).unwrap();
        dir
    }

    fn channel(channel_id: i64, name: &str) -> ChannelEntry {
        ChannelEntry {
            name: name.to_string(),
            channel_id,
            access_hash: -channel_id,
            encrypted: channel_id % 2 == 0,
        }
    }

    fn as_json(entries: &[ChannelEntry]) -> serde_json::Value {
        serde_json::to_value(entries).unwrap()
    }

    #[test]
    fn without_a_cache_file_there_are_no_cached_channels() {
        let dir = empty_data_dir();
        assert!(read_channel_cache().unwrap().is_empty());
        util::remove_dir(&dir).unwrap();
    }

    #[test]
    fn saved_channels_read_back_in_the_same_order() {
        let dir = empty_data_dir();
        let channels = [channel(2, "Work"), channel(1, "Photos")];
        write_channel_cache(&channels).unwrap();
        assert_eq!(as_json(&read_channel_cache().unwrap()), as_json(&channels));
        util::remove_dir(&dir).unwrap();
    }

    #[test]
    fn saving_replaces_the_list_and_leaves_no_temporary_file() {
        let dir = empty_data_dir();
        write_channel_cache(&[channel(1, "Photos"), channel(2, "Work")]).unwrap();
        write_channel_cache(&[channel(2, "Work")]).unwrap();

        assert_eq!(
            as_json(&read_channel_cache().unwrap()),
            as_json(&[channel(2, "Work")])
        );
        let files: Vec<String> = std::fs::read_dir(&*dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(files, vec![util::CHANNEL_CACHE_FILE.to_string()]);
        util::remove_dir(&dir).unwrap();
    }

    #[test]
    fn a_cache_file_saved_by_an_earlier_run_reads_back() {
        let dir = empty_data_dir();
        std::fs::create_dir_all(&*dir).unwrap();
        std::fs::write(
            dir.join(util::CHANNEL_CACHE_FILE),
            br#"[{"name":"Work","channel_id":2,"access_hash":-2,"encrypted":true}]"#,
        )
        .unwrap();
        assert_eq!(
            as_json(&read_channel_cache().unwrap()),
            as_json(&[channel(2, "Work")])
        );
        util::remove_dir(&dir).unwrap();
    }

    #[test]
    fn a_corrupt_cache_file_is_reported_rather_than_read_as_no_channels() {
        let dir = empty_data_dir();
        std::fs::create_dir_all(&*dir).unwrap();
        std::fs::write(dir.join(util::CHANNEL_CACHE_FILE), b"[{not json").unwrap();
        assert!(read_channel_cache().is_err());
        util::remove_dir(&dir).unwrap();
    }
}
