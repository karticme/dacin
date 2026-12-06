use crate::login::{self, LoginMethod, LoginStep};
use crate::types::*;
use crate::util;
use grammers_client::SignInError;
use std::time::{Duration, Instant};

/// After Telegram confirms the session is active, skip re-checking for this long.
const SESSION_CONFIRMATION_COOLDOWN: Duration = Duration::from_secs(30);
use tauri::State;

fn telegram_error(error: impl std::fmt::Display) -> String {
    let detail = error.to_string().to_uppercase();

    // Keep Telegram's error name so the frontend can recognise an ended session.
    if let Some(name) = login::SESSION_ENDED_ERRORS
        .iter()
        .find(|name| detail.contains(*name))
    {
        return format!("Your Telegram session has ended ({name}). Log in again.");
    }

    if detail.contains("PHONE_NUMBER_UNOCCUPIED") {
        "Account with this number does not exist. Make sure you entered the correct number."
    } else if detail.contains("PHONE_NUMBER_INVALID") {
        "Enter a valid phone number with the correct country code."
    } else if detail.contains("PHONE_NUMBER_BANNED") {
        "This phone number cannot be used to sign in to Telegram."
    } else if detail.contains("PHONE_CODE_EXPIRED") {
        "That login code has expired. Request a new code and try again."
    } else if detail.contains("PHONE_CODE_INVALID") {
        "That login code is not valid."
    } else if detail.contains("FLOOD_WAIT")
        || detail.contains("PHONE_CODE_FLOOD")
        || detail.contains("PHONE_NUMBER_FLOOD")
    {
        "Too many attempts. Please wait a while before trying again."
    } else if detail.contains("NETWORK")
        || detail.contains("CONNECTION")
        || detail.contains("TIMED OUT")
    {
        "Unable to reach Telegram. Check your internet connection and try again."
    } else {
        "Telegram could not complete this request. Please try again."
    }
    .to_string()
}

fn valid_phone(phone: &str) -> bool {
    let digits = phone.strip_prefix('+').unwrap_or(phone);
    phone.starts_with('+')
        && (8..=15).contains(&digits.len())
        && digits.chars().all(|character| character.is_ascii_digit())
}

async fn check_authorized(client: &grammers_client::Client) -> Result<Option<bool>, String> {
    match tokio::time::timeout(Duration::from_secs(10), client.is_authorized()).await {
        Ok(Ok(authorized)) => Ok(Some(authorized)),
        Ok(Err(error)) => Err(telegram_error(error)),
        Err(_) => Ok(None),
    }
}

fn authorized_message() -> AuthResponse {
    util::write_session_marker();
    util::status(AuthState::Authorized, "Telegram session is active.")
}

async fn profile_photo_bytes(
    client: &grammers_client::Client,
    photo: Option<grammers_client::media::ChatPhoto>,
) -> Option<Vec<u8>> {
    const MAX_PROFILE_PHOTO_BYTES: usize = 2 * 1024 * 1024;

    let photo = photo?;
    let mut download = client.iter_download(&photo);
    let mut bytes = Vec::new();

    while let Ok(Some(chunk)) = download.next().await {
        if bytes.len() + chunk.len() > MAX_PROFILE_PHOTO_BYTES {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }

    (!bytes.is_empty()).then_some(bytes)
}

#[tauri::command]
pub(crate) async fn set_credentials(
    phone: String,
    state: State<'_, TelegramState>,
) -> Result<AuthResponse, String> {
    if !valid_phone(&phone) {
        return Err("Enter a valid phone number with the correct country code.".to_string());
    }

    let service = state.set_service(phone).await?;

    match check_authorized(&service.client).await? {
        Some(true) => Ok(authorized_message()),
        Some(false) | None => Ok(util::status(
            AuthState::Ready,
            "Credentials saved. Send a login code to continue.",
        )),
    }
}

#[tauri::command]
pub(crate) async fn start_auth(state: State<'_, TelegramState>) -> Result<AuthResponse, String> {
    let service = state.service().await?;
    if matches!(check_authorized(&service.client).await?, Some(true)) {
        return Ok(authorized_message());
    }

    let step = login::send_code(
        &service,
        &service.phone().await?,
        util::telegram_api_id()?,
        &util::telegram_api_hash()?,
    )
    .await
    .map_err(telegram_error)?;
    apply_step(&service, step).await
}

#[tauri::command]
pub(crate) async fn resend_code(state: State<'_, TelegramState>) -> Result<AuthResponse, String> {
    let service = state.service().await?;
    let pending = service
        .pending_code
        .lock()
        .await
        .clone()
        .ok_or_else(|| "Request a login code before asking for another one".to_string())?;

    let step = login::resend_code(&service, &pending)
        .await
        .map_err(telegram_error)?;
    apply_step(&service, step).await
}

#[tauri::command]
pub(crate) async fn submit_code(
    code: String,
    state: State<'_, TelegramState>,
) -> Result<AuthResponse, String> {
    let service = state.service().await?;
    let pending = service
        .pending_code
        .lock()
        .await
        .clone()
        .ok_or_else(|| "Request a login code before submitting it".to_string())?;

    match login::sign_in(&service, &pending, &code).await {
        Ok(step) => apply_step(&service, step).await,
        Err(error) => {
            if error.is("PHONE_CODE_EXPIRED") {
                *service.pending_code.lock().await = None;
            }
            Err(telegram_error(error))
        }
    }
}

/// Desktop builds log in by QR code; mobile builds by phone number and code.
#[tauri::command]
pub(crate) fn login_method() -> LoginMethod {
    LoginMethod::for_platform(cfg!(mobile))
}

#[tauri::command]
pub(crate) async fn start_qr_login(
    state: State<'_, TelegramState>,
) -> Result<AuthResponse, String> {
    let service = state.service().await?;
    qr_login_step(&service).await
}

#[tauri::command]
pub(crate) async fn wait_qr_login(
    expires: i32,
    generation: u64,
    state: State<'_, TelegramState>,
) -> Result<AuthResponse, String> {
    let service = state.service().await?;
    login::wait_for_qr_scan(&service, expires, generation).await;
    qr_login_step(&service).await
}

async fn qr_login_step(service: &TelegramService) -> Result<AuthResponse, String> {
    if matches!(check_authorized(&service.client).await?, Some(true)) {
        return Ok(authorized_message());
    }

    let step = login::export_qr(
        service,
        util::telegram_api_id()?,
        &util::telegram_api_hash()?,
    )
    .await
    .map_err(telegram_error)?;
    apply_step(service, step).await
}

async fn apply_step(service: &TelegramService, step: LoginStep) -> Result<AuthResponse, String> {
    match step {
        LoginStep::Authorized { phone } => {
            *service.pending_code.lock().await = None;
            *service.password_token.lock().await = None;
            remember_account_phone(service, phone).await?;
            Ok(authorized_message())
        }
        LoginStep::PasswordRequired(password_token) => {
            *service.pending_code.lock().await = None;
            *service.password_token.lock().await = Some(password_token);
            Ok(util::status(
                AuthState::NeedsPassword,
                "Two-factor authentication is enabled. Enter your Telegram password.",
            ))
        }
        LoginStep::CodeSent(pending) => {
            let info = pending.info.clone();
            *service.pending_code.lock().await = Some(pending);
            *service.password_token.lock().await = None;
            Ok(util::status(
                AuthState::CodeSent,
                login::code_sent_message(&info.delivery),
            )
            .with_code(info))
        }
        LoginStep::Qr(qr) => Ok(util::status(
            AuthState::QrReady,
            "Scan the QR code with Telegram on your phone.",
        )
        .with_qr(qr)),
        LoginStep::SignUpRequired => {
            Err("Telegram sign-up must be completed in an official client first.".to_string())
        }
        LoginStep::PaymentRequired => Err(
            "Telegram requires a paid login for this number, which Dacin doesn't support. \
             Log in with a QR code instead."
                .to_string(),
        ),
    }
}

#[tauri::command]
pub(crate) async fn check_password(
    password: String,
    state: State<'_, TelegramState>,
) -> Result<AuthResponse, String> {
    let service = state.service().await?;
    let password_token = service
        .password_token
        .lock()
        .await
        .take()
        .ok_or_else(|| "Telegram has not requested a password yet".to_string())?;

    match service
        .client
        .check_password(password_token, password.as_bytes())
        .await
    {
        Ok(user) => {
            *service.pending_code.lock().await = None;
            remember_account_phone(&service, user.phone().map(str::to_owned)).await?;
            Ok(authorized_message())
        }
        Err(SignInError::InvalidPassword(password_token)) => {
            *service.password_token.lock().await = Some(password_token);
            Err("That Telegram password is not valid.".to_string())
        }
        Err(SignInError::PasswordRequired(password_token)) => {
            *service.password_token.lock().await = Some(password_token);
            Err("Telegram still requires a password for this session.".to_string())
        }
        Err(SignInError::Other(error)) => Err(telegram_error(error)),
        Err(SignInError::InvalidCode) => Err(
            "Telegram no longer accepts the previous code token. Request a new code.".to_string(),
        ),
        Err(SignInError::SignUpRequired) => {
            Err("Telegram sign-up is required before password verification can finish.".to_string())
        }
    }
}

#[tauri::command]
pub(crate) async fn restore_session(
    state: State<'_, TelegramState>,
) -> Result<AuthResponse, String> {
    // Fast path: if the session marker file exists, the user is logged in.
    if util::session_marker_exists() {
        // Ensure service singleton is initialized
        let _ = state.service().await;
        return Ok(authorized_message());
    }

    // Cold path: no marker means either first run or signed out.
    let service = state.service().await?;
    if !service.has_phone().await {
        return Ok(util::status(
            AuthState::MissingCredentials,
            "No saved Telegram session found. Enter your phone number to sign in.",
        ));
    }

    if matches!(check_authorized(&service.client).await?, Some(true)) {
        return Ok(authorized_message());
    }
    if service.password_token.lock().await.is_some() {
        return Ok(util::status(
            AuthState::NeedsPassword,
            "Enter your Telegram password to finish signing in.",
        ));
    }
    if let Some(pending) = service.pending_code.lock().await.clone() {
        return Ok(util::status(
            AuthState::CodeSent,
            login::code_sent_message(&pending.info.delivery),
        )
        .with_code(pending.info));
    }

    Ok(util::status(
        AuthState::Ready,
        "Credentials loaded. Send a login code to continue.",
    ))
}

#[tauri::command]
pub(crate) async fn is_authorized(state: State<'_, TelegramState>) -> Result<bool, String> {
    let service = match state.service().await {
        Ok(service) => service,
        Err(_) => return Ok(false),
    };

    Ok(check_authorized(&service.client).await?.unwrap_or(false))
}

#[tauri::command]
pub(crate) async fn get_profile(
    state: State<'_, TelegramState>,
) -> Result<TelegramProfile, String> {
    let service = state.service().await?;
    if !matches!(check_authorized(&service.client).await?, Some(true)) {
        return Err("Sign in to Telegram before loading your profile.".to_string());
    }

    let user = service.client.get_me().await.map_err(telegram_error)?;
    let mut profile = TelegramProfile {
        id: user
            .id()
            .bare_id()
            .ok_or_else(|| "Telegram did not return your account id.".to_string())?,
        first_name: user.first_name().map(str::to_owned),
        last_name: user.last_name().map(str::to_owned),
        full_name: user.full_name(),
        username: user.username().map(str::to_owned),
        phone: user.phone().map(str::to_owned),
        photo_bytes: None,
    };

    let photo = grammers_client::peer::Peer::User(user)
        .photo(false)
        .await
        .unwrap_or_else(|error| {
            eprintln!("[auth] could not load profile photo: {error}");
            None
        });
    profile.photo_bytes = profile_photo_bytes(&service.client, photo).await;

    Ok(profile)
}

#[tauri::command]
pub(crate) async fn sign_out(state: State<'_, TelegramState>) -> Result<AuthResponse, String> {
    let service = state.service().await?;
    match service.client.sign_out().await {
        Ok(_) => {}
        // Already signed out on Telegram's side (for example ended from another device).
        Err(error) if login::is_session_ended(&error) => {}
        Err(error) => return Err(telegram_error(error)),
    }
    state.end_session().await?;
    Ok(util::status(AuthState::MissingCredentials, "Signed out."))
}

/// Asks Telegram whether this session still exists and, only if Telegram says it doesn't,
/// clears local account data. Error text alone never ends a session, because it can
/// contain user-supplied text such as channel names.
#[tauri::command]
pub(crate) async fn confirm_session_ended(state: State<'_, TelegramState>) -> Result<bool, String> {
    let service = state.service().await?;
    // Holding the lock makes concurrent checks wait for one answer from Telegram.
    let mut confirmed_at = service.session_confirmed_at.lock().await;
    if recently_confirmed_active(*confirmed_at, Instant::now(), SESSION_CONFIRMATION_COOLDOWN) {
        return Ok(false);
    }

    let authorized = check_authorized(&service.client).await?;
    if authorized == Some(true) {
        *confirmed_at = Some(Instant::now());
    }
    drop(confirmed_at);

    let ended = session_ended(authorized);
    if ended {
        state.end_session().await?;
    }
    Ok(ended)
}

fn recently_confirmed_active(last: Option<Instant>, now: Instant, cooldown: Duration) -> bool {
    last.is_some_and(|confirmed| now.duration_since(confirmed) < cooldown)
}

/// `None` means Telegram could not be asked (for example a timeout), which never ends a session.
fn session_ended(authorized: Option<bool>) -> bool {
    authorized == Some(false)
}

/// Saves the phone Telegram reports after login, so a QR login can derive encryption keys.
async fn remember_account_phone(
    service: &TelegramService,
    phone: Option<String>,
) -> Result<(), String> {
    match phone {
        Some(phone) => service.remember_phone(util::telegram_phone(&phone)).await,
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(desktop)]
    #[test]
    fn desktop_builds_offer_qr_login() {
        assert_eq!(login_method(), LoginMethod::Qr);
    }

    #[test]
    fn session_ended_errors_keep_the_telegram_error_name() {
        let message = telegram_error(
            "request error: rpc error 401: AUTH_KEY_UNREGISTERED caused by messages.getDialogFilters",
        );
        assert!(message.contains("AUTH_KEY_UNREGISTERED"));
        assert!(message.contains("Log in again"));
    }

    #[test]
    fn a_recent_active_confirmation_skips_asking_telegram_again() {
        let now = std::time::Instant::now();
        let cooldown = std::time::Duration::from_secs(30);
        assert!(recently_confirmed_active(
            Some(now - std::time::Duration::from_secs(10)),
            now,
            cooldown
        ));
        assert!(!recently_confirmed_active(
            Some(now - std::time::Duration::from_secs(31)),
            now,
            cooldown
        ));
        assert!(!recently_confirmed_active(None, now, cooldown));
    }

    #[test]
    fn only_telegram_saying_unauthorized_ends_the_session() {
        assert!(session_ended(Some(false)));
        assert!(!session_ended(Some(true)));
        assert!(!session_ended(None));
    }

    #[test]
    fn password_errors_are_not_reported_as_an_ended_session() {
        let message = telegram_error("rpc error 401: SESSION_PASSWORD_NEEDED");
        assert!(!message.contains("Log in again"));
    }
}
