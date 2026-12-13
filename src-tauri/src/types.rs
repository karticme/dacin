use crate::login::{CodeInfo, PendingCode, QrInfo};
use grammers_client::client::PasswordToken;
use grammers_client::Client;
use grammers_mtsender::{
    AutoSleep, ConnectionParams, InvocationError, RetryContext, RetryPolicy, SenderPool,
    SenderPoolFatHandle,
};
use grammers_session::storages::SqliteSession;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::ops::ControlFlow;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{watch, Mutex};

/// Repeats a request up to 5 times, one second apart, when the connection is lost: Wi-Fi that has
/// only just come back often needs a few tries. Everything else is up to grammers' own policy.
struct RetryLostConnection;

impl RetryPolicy for RetryLostConnection {
    fn should_retry(&self, context: &RetryContext) -> ControlFlow<(), Duration> {
        match context.error {
            InvocationError::Io(_) | InvocationError::Dropped(_)
                if context.fail_count.get() <= 5 =>
            {
                ControlFlow::Continue(Duration::from_secs(1))
            }
            _ => AutoSleep::default().should_retry(context),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub(crate) struct StoredCredentials {
    pub phone: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum AuthState {
    MissingCredentials,
    Ready,
    CodeSent,
    QrReady,
    NeedsPassword,
    Authorized,
}

#[derive(Debug, Serialize)]
pub(crate) struct AuthResponse {
    pub state: AuthState,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<CodeInfo>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub qr: Option<QrInfo>,
}

impl AuthResponse {
    pub fn with_code(mut self, code: CodeInfo) -> Self {
        self.code = Some(code);
        self
    }

    pub fn with_qr(mut self, qr: QrInfo) -> Self {
        self.qr = Some(qr);
        self
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TelegramProfile {
    pub id: i64,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub full_name: String,
    pub username: Option<String>,
    pub phone: Option<String>,
    pub photo_bytes: Option<Vec<u8>>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub(crate) struct ChannelEntry {
    pub name: String,
    pub channel_id: i64,
    pub access_hash: i64,
    pub encrypted: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FileItem {
    pub id: String,
    pub name: String,
    pub item_type: String,
    pub mime_type: String,
    pub size: u64,
    pub parent_id: String,
    pub channel_id: i64,
    pub message_id: i32,
    pub document_message_id: Option<i32>,
    pub created_at: String,
    pub updated_at: String,
    pub encrypted_file_key: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub(crate) struct InnerMeta {
    pub id: String,
    pub n: String,
    pub t: String,
    pub m: String,
    pub s: u64,
    pub p: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub d: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub k: Option<String>,
    pub c: String,
    pub u: String,
}

pub(crate) struct TelegramService {
    pub client: Client,
    pub session: Arc<SqliteSession>,
    pub pool: SenderPoolFatHandle,
    /// Account phone, unknown until set on the login form or reported by Telegram after login.
    phone: Mutex<Option<String>>,
    pub pending_code: Mutex<Option<PendingCode>>,
    pub password_token: Mutex<Option<PasswordToken>>,
    /// Counts Telegram's `updateLoginToken` updates (a QR login token was accepted).
    pub login_token_updates: watch::Sender<u64>,
    /// When Telegram last confirmed this session is still authorized.
    pub session_confirmed_at: Mutex<Option<Instant>>,
    /// Per-channel metadata keys derived from Argon2(phone, salt).
    /// Populated by `setup_storage` for encrypted channels.
    pub channel_keys: Mutex<HashMap<i64, [u8; 32]>>,
    /// Serialises writes to the on-disk item cache and tracks changes per channel.
    pub item_cache: crate::files::cache::ItemCache,
    /// Cancel signals of the uploads and downloads that haven't finished, by transfer id.
    pub transfers: std::sync::Mutex<HashMap<String, Arc<tokio::sync::Notify>>>,
    pub thumbnail_sources: crate::files::thumbnail::ThumbnailSources,
}

pub(crate) struct TelegramState {
    pub service: Mutex<Option<Arc<TelegramService>>>,
}

impl TelegramState {
    pub fn new() -> Self {
        Self {
            service: Mutex::new(None),
        }
    }

    /// Starts a fresh Telegram client for `phone`, stopping the one it replaces.
    pub async fn set_service(&self, phone: String) -> Result<Arc<TelegramService>, String> {
        let mut guard = self.service.lock().await;
        let service = Arc::new(TelegramService::new(None).await?);
        service.remember_phone(phone).await?;
        if let Some(previous) = guard.replace(service.clone()) {
            previous.pool.quit();
        }
        Ok(service)
    }

    pub async fn service(&self) -> Result<Arc<TelegramService>, String> {
        let mut guard = self.service.lock().await;
        if let Some(service) = guard.as_ref() {
            return Ok(service.clone());
        }

        let phone = crate::util::load_credentials()
            .await?
            .map(|credentials| credentials.phone);
        let service = Arc::new(TelegramService::new(phone).await?);
        *guard = Some(service.clone());
        Ok(service)
    }

    /// Stops the Telegram client and deletes all local data for the signed-in account.
    pub async fn end_session(&self) -> Result<(), String> {
        let mut guard = self.service.lock().await;
        if let Some(service) = guard.take() {
            service.pool.quit();
        }
        // Keep holding the lock until the files are gone, so no request can open the old
        // session database in between.
        crate::util::remove_account_files(&crate::util::app_data_dir()?)?;
        crate::util::remove_dir(&crate::util::file_cache_dir()?)
            .map_err(|error| format!("Could not remove opened files ({error})"))
    }
}

impl TelegramService {
    async fn new(phone: Option<String>) -> Result<Self, String> {
        let session_path = crate::util::session_path()?;
        if let Some(parent) = session_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|error| format!("Failed to create session directory: {error}"))?;
            crate::util::remove_retired_session_files(parent)?;
        }

        let session = Arc::new(
            SqliteSession::open(&session_path)
                .await
                .map_err(|error| format!("Failed to open session database: {error}"))?,
        );
        let api_id = crate::util::telegram_api_id()?;
        let SenderPool {
            runner,
            handle,
            updates,
        } = SenderPool::with_configuration(
            session.clone(),
            api_id,
            ConnectionParams {
                retry_policy: Box::new(RetryLostConnection),
                ..ConnectionParams::default()
            },
        );
        let client = Client::new(handle.clone());
        let (login_token_updates, _) = watch::channel(0);
        tauri::async_runtime::spawn(runner.run());
        tauri::async_runtime::spawn(crate::login::watch_login_token_updates(
            updates,
            login_token_updates.clone(),
        ));

        Ok(Self {
            client,
            session,
            pool: handle,
            phone: Mutex::new(phone),
            pending_code: Mutex::new(None),
            password_token: Mutex::new(None),
            login_token_updates,
            session_confirmed_at: Mutex::new(None),
            channel_keys: Mutex::new(HashMap::new()),
            item_cache: crate::files::cache::ItemCache::default(),
            transfers: Default::default(),
            thumbnail_sources: Default::default(),
        })
    }

    pub async fn phone(&self) -> Result<String, String> {
        self.phone
            .lock()
            .await
            .clone()
            .ok_or_else(|| "Your phone number isn't known yet. Log in again.".to_string())
    }

    pub async fn has_phone(&self) -> bool {
        self.phone.lock().await.is_some()
    }

    /// Saves the account phone to disk and keeps it for this session.
    pub async fn remember_phone(&self, phone: String) -> Result<(), String> {
        crate::util::save_credentials(&StoredCredentials {
            phone: phone.clone(),
        })
        .await?;
        *self.phone.lock().await = Some(phone);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use grammers_mtsender::RpcError;
    use std::num::NonZeroU32;

    fn retry(error: InvocationError, fail_count: u32) -> ControlFlow<(), Duration> {
        RetryLostConnection.should_retry(&RetryContext {
            fail_count: NonZeroU32::new(fail_count).unwrap(),
            slept_so_far: Duration::ZERO,
            error,
        })
    }

    #[test]
    fn a_lost_connection_is_retried_five_times() {
        let lost = || InvocationError::Io(std::io::ErrorKind::ConnectionReset.into());
        let dropped = || InvocationError::Dropped("the connection ended");
        let again = ControlFlow::Continue(Duration::from_secs(1));
        for fail_count in 1..=5 {
            assert_eq!(retry(lost(), fail_count), again);
            assert_eq!(retry(dropped(), fail_count), again);
        }
        assert_eq!(retry(lost(), 6), ControlFlow::Break(()));
        assert_eq!(retry(dropped(), 6), ControlFlow::Break(()));
    }

    #[test]
    fn telegrams_own_answers_are_handled_as_before() {
        let answer = |code, name: &str, value| {
            InvocationError::Rpc(RpcError {
                code,
                name: name.to_string(),
                value,
                caused_by: None,
            })
        };
        let wait = |seconds| answer(420, "FLOOD_WAIT", Some(seconds));
        assert_eq!(
            retry(wait(30), 1),
            ControlFlow::Continue(Duration::from_secs(30))
        );
        assert_eq!(retry(wait(30), 2), ControlFlow::Break(()));
        assert_eq!(retry(wait(61), 1), ControlFlow::Break(()));
        assert_eq!(
            retry(answer(400, "CHANNEL_INVALID", None), 1),
            ControlFlow::Break(())
        );
    }
}
