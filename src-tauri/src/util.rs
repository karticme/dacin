use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tauri::Manager;

static APP_DATA_DIR: OnceLock<PathBuf> = OnceLock::new();
static FILE_CACHE_DIR: OnceLock<PathBuf> = OnceLock::new();

pub(crate) fn init_app_dirs(app: &tauri::App) {
    match app.path().app_local_data_dir() {
        Ok(path) => {
            let app_dir = path.join("Dacin");
            if std::fs::create_dir_all(&app_dir).is_ok() {
                let _ = APP_DATA_DIR.set(app_dir);
            }
        }
        Err(error) => eprintln!("[config] Failed to resolve app data directory: {error}"),
    }
    match app.path().app_cache_dir() {
        Ok(path) => {
            let dir = path.join("files");
            // Left behind only when Dacin was killed during a download.
            if let Err(error) = remove_dir(&dir.join(PARTS_DIR)) {
                eprintln!("[cache] could not remove unfinished downloads: {error}");
            }
            let _ = FILE_CACHE_DIR.set(dir);
        }
        Err(error) => eprintln!("[config] Failed to resolve the cache directory: {error}"),
    }
}

pub(crate) const BASE64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;
pub(crate) const VERIFICATION_PLAINTEXT: &str = "DACIN_VERIFIED_STORAGE";

pub(crate) const CREDENTIALS_FILE: &str = "telegram-credentials.json";
pub(crate) const SESSION_FILE: &str = "telegram-session.sqlite";
pub(crate) const SESSION_MARKER_FILE: &str = ".session_active";
pub(crate) const CHANNEL_CACHE_FILE: &str = "dacin_channels.json";
/// Folder holding one file per channel with its cached file and folder metadata.
pub(crate) const ITEM_CACHE_DIR: &str = "item_cache";
/// Folder inside the file cache for downloads that haven't finished.
pub(crate) const PARTS_DIR: &str = "parts";
/// Marks a session database that a logout could not delete yet; it is deleted on the next start.
pub(crate) const SESSION_RETIRED_FILE: &str = ".session_retired";
/// Temporary files SQLite may keep next to the session database.
const SQLITE_SIDE_FILE_SUFFIXES: [&str; 3] = ["-journal", "-wal", "-shm"];

pub(crate) fn app_data_dir() -> Result<PathBuf, String> {
    APP_DATA_DIR
        .get()
        .cloned()
        .ok_or_else(|| "Could not resolve a local application data directory".to_string())
}

/// Where readable copies of opened files are kept. It is the system's cache folder, which
/// backups such as Time Machine leave out, because files of encrypted channels are decrypted here.
pub(crate) fn file_cache_dir() -> Result<PathBuf, String> {
    FILE_CACHE_DIR
        .get()
        .cloned()
        .ok_or_else(|| "Could not resolve the cache directory".to_string())
}

/// Removes a directory with everything in it; one that doesn't exist counts as removed.
pub(crate) fn remove_dir(dir: &Path) -> Result<(), String> {
    match std::fs::remove_dir_all(dir) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
            Err(format!("{}: {error}", dir.display()))
        }
        _ => Ok(()),
    }
}

/// Points the app at a data directory outside Tauri, for tests that need a real session.
#[cfg(test)]
pub(crate) fn set_app_data_dir_for_tests(dir: PathBuf) {
    let _ = FILE_CACHE_DIR.set(dir.join("files"));
    APP_DATA_DIR
        .set(dir)
        .expect("the app data directory can only be set once per test run");
}

/// Writes `data` to a temporary file next to `path`, then renames it over `path`, so readers
/// never see a half-written file and a crash leaves the previous version in place.
pub(crate) fn write_atomic(path: &Path, data: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| format!("{} has no parent directory", path.display()))?;
    std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let file_name = path
        .file_name()
        .ok_or_else(|| format!("{} has no file name", path.display()))?
        .to_string_lossy();
    let temporary = parent.join(format!(".{file_name}.{}.tmp", uuid::Uuid::new_v4()));
    std::fs::write(&temporary, data).map_err(|error| error.to_string())?;
    std::fs::rename(&temporary, path).map_err(|error| {
        let _ = std::fs::remove_file(&temporary);
        error.to_string()
    })
}

fn credentials_path() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join(CREDENTIALS_FILE))
}

pub(crate) fn session_path() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join(SESSION_FILE))
}

/// A zero-byte marker file written after a successful login.
/// Checking its existence is instant (no network) and replaces the
/// live `GetState` Telegram RPC call on cold start.
pub(crate) fn session_marker_path() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join(SESSION_MARKER_FILE))
}

pub(crate) fn write_session_marker() {
    if let Ok(path) = session_marker_path() {
        let _ = std::fs::write(path, b"");
    }
}

fn session_file_names() -> impl Iterator<Item = String> {
    std::iter::once(SESSION_FILE.to_string()).chain(
        SQLITE_SIDE_FILE_SUFFIXES
            .iter()
            .map(|suffix| format!("{SESSION_FILE}{suffix}")),
    )
}

/// Removes the named files from `dir`, returning a description of each one that failed.
fn remove_files(dir: &Path, names: impl Iterator<Item = String>) -> Vec<String> {
    names
        .filter_map(|name| match std::fs::remove_file(dir.join(&name)) {
            Ok(()) => None,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
            Err(error) => Some(format!("{name}: {error}")),
        })
        .collect()
}

/// Deletes everything Dacin stores locally for the signed-in account: saved phone,
/// channel cache, item cache, logged-in marker, and the Telegram session database. A session
/// database that can't be deleted yet (for example still locked on Windows) is marked retired
/// and deleted before the next session opens.
pub(crate) fn remove_account_files(dir: &Path) -> Result<(), String> {
    let mut failures = remove_files(
        dir,
        [CREDENTIALS_FILE, CHANNEL_CACHE_FILE, SESSION_MARKER_FILE]
            .into_iter()
            .map(str::to_string),
    );
    failures.extend(remove_dir(&dir.join(ITEM_CACHE_DIR)).err());
    if !remove_files(dir, session_file_names()).is_empty() {
        std::fs::write(dir.join(SESSION_RETIRED_FILE), b"")
            .map_err(|error| format!("Could not mark the old session for removal: {error}"))?;
    }

    if failures.is_empty() {
        Ok(())
    } else {
        Err(format!(
            "Could not remove local account data ({})",
            failures.join(", ")
        ))
    }
}

/// Deletes a session database an earlier logout could not delete, before a new session opens it.
pub(crate) fn remove_retired_session_files(dir: &Path) -> Result<(), String> {
    let marker = dir.join(SESSION_RETIRED_FILE);
    if !marker.exists() {
        return Ok(());
    }
    let failures = remove_files(dir, session_file_names());
    if !failures.is_empty() {
        return Err(format!(
            "Could not remove the previous session ({})",
            failures.join(", ")
        ));
    }
    std::fs::remove_file(marker)
        .map_err(|error| format!("Could not clear the old session marker: {error}"))
}

/// Only web pages may be opened in the browser; other schemes (`file:`, custom app links)
/// could open local files or launch apps.
pub(crate) fn is_allowed_external_url(url: &str) -> bool {
    url.strip_prefix("https://").is_some_and(|rest| {
        let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
        !host.is_empty() && !url.chars().any(|c| c.is_whitespace() || c.is_control())
    })
}

/// RFC 3339 timestamp with an explicit `+00:00` offset, the format stored in file metadata.
pub(crate) fn rfc3339(timestamp: jiff::Timestamp) -> String {
    timestamp
        .display_with_offset(jiff::tz::Offset::UTC)
        .to_string()
}

pub(crate) fn now_rfc3339() -> String {
    rfc3339(jiff::Timestamp::now())
}

/// Telegram reports the account phone without `+`; the login form saves it with `+`.
/// Account encryption keys are derived from this exact string, so both must match.
pub(crate) fn telegram_phone(phone: &str) -> String {
    if phone.starts_with('+') {
        phone.to_string()
    } else {
        format!("+{phone}")
    }
}

pub(crate) fn session_marker_exists() -> bool {
    session_marker_path().map(|p| p.exists()).unwrap_or(false)
}

pub(crate) async fn load_credentials() -> Result<Option<crate::types::StoredCredentials>, String> {
    let path = credentials_path()?;
    match tokio::fs::read_to_string(path).await {
        Ok(content) => serde_json::from_str(&content)
            .map(Some)
            .map_err(|error| format!("Failed to parse saved credentials: {error}")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("Failed to read saved credentials: {error}")),
    }
}

pub(crate) async fn save_credentials(
    credentials: &crate::types::StoredCredentials,
) -> Result<(), String> {
    let path = credentials_path()?;
    let payload = serde_json::to_string(credentials)
        .map_err(|error| format!("Failed to serialize credentials: {error}"))?;
    tokio::fs::write(path, payload)
        .await
        .map_err(|error| format!("Failed to save credentials: {error}"))
}

pub(crate) fn telegram_api_id() -> Result<i32, String> {
    std::env::var("TELEGRAM_API_ID")
        .map_err(|_| "TELEGRAM_API_ID environment variable is not set".to_string())?
        .parse::<i32>()
        .map_err(|error| format!("TELEGRAM_API_ID must be a valid integer: {error}"))
}

pub(crate) fn telegram_api_hash() -> Result<String, String> {
    std::env::var("TELEGRAM_API_HASH")
        .map_err(|_| "TELEGRAM_API_HASH environment variable is not set".to_string())
}

pub(crate) fn status(
    state: crate::types::AuthState,
    message: impl Into<String>,
) -> crate::types::AuthResponse {
    crate::types::AuthResponse {
        state,
        message: message.into(),
        code: None,
        qr: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dacin-test-{name}-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn telegram_phone_adds_the_plus_prefix() {
        assert_eq!(telegram_phone("911234567890"), "+911234567890");
    }

    #[test]
    fn telegram_phone_keeps_an_existing_plus_prefix() {
        assert_eq!(telegram_phone("+911234567890"), "+911234567890");
    }

    #[test]
    fn removes_every_local_account_file_and_nothing_else() {
        let dir = test_dir("account-files");
        for name in [
            CREDENTIALS_FILE,
            CHANNEL_CACHE_FILE,
            SESSION_MARKER_FILE,
            SESSION_FILE,
            "telegram-session.sqlite-journal",
            "telegram-session.sqlite-wal",
            "telegram-session.sqlite-shm",
            "unrelated.txt",
        ] {
            std::fs::write(dir.join(name), b"data").unwrap();
        }

        remove_account_files(&dir).unwrap();

        let remaining: Vec<String> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(remaining, vec!["unrelated.txt".to_string()]);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_session_database_that_cannot_be_removed_is_retired_for_the_next_start() {
        let dir = test_dir("locked-session");
        std::fs::create_dir(dir.join(SESSION_FILE)).unwrap();
        std::fs::write(dir.join(CREDENTIALS_FILE), b"data").unwrap();

        remove_account_files(&dir).unwrap();

        assert!(!dir.join(CREDENTIALS_FILE).exists());
        assert!(dir.join(SESSION_RETIRED_FILE).exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn retired_session_files_are_removed_before_the_next_session() {
        let dir = test_dir("retired-session");
        for name in [
            SESSION_FILE,
            "telegram-session.sqlite-wal",
            SESSION_RETIRED_FILE,
        ] {
            std::fs::write(dir.join(name), b"data").unwrap();
        }

        remove_retired_session_files(&dir).unwrap();

        assert!(std::fs::read_dir(&dir).unwrap().next().is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn without_a_retired_marker_the_session_database_is_kept() {
        let dir = test_dir("active-session");
        std::fs::write(dir.join(SESSION_FILE), b"data").unwrap();

        remove_retired_session_files(&dir).unwrap();

        assert!(dir.join(SESSION_FILE).exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn only_https_links_can_be_opened() {
        assert!(is_allowed_external_url("https://github.com/karticme/dacin"));
        for url in [
            "http://example.com",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "tg://login?token=abc",
            "https://",
            " https://example.com",
            "https://exa mple.com",
        ] {
            assert!(!is_allowed_external_url(url), "{url}");
        }
    }

    #[test]
    fn timestamps_use_an_explicit_utc_offset() {
        let timestamp = jiff::Timestamp::from_second(1).unwrap();
        assert_eq!(rfc3339(timestamp), "1970-01-01T00:00:01+00:00");
    }

    #[test]
    fn removing_account_files_also_removes_the_item_cache() {
        let dir = test_dir("item-cache");
        let cache_dir = dir.join(ITEM_CACHE_DIR);
        std::fs::create_dir_all(&cache_dir).unwrap();
        std::fs::write(cache_dir.join("7.json"), b"{}").unwrap();

        remove_account_files(&dir).unwrap();

        assert!(!cache_dir.exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn an_atomic_write_replaces_the_file_and_leaves_no_temporary_file() {
        let dir = test_dir("atomic");
        let path = dir.join("cache.json");
        write_atomic(&path, b"old").unwrap();
        write_atomic(&path, b"new").unwrap();

        assert_eq!(std::fs::read(&path).unwrap(), b"new");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn removing_account_files_that_do_not_exist_succeeds() {
        let dir = test_dir("no-account-files");
        assert!(remove_account_files(&dir).is_ok());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
