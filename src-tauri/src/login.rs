//! Telegram login flows built on raw API calls.
//!
//! grammers' `request_login_code` drops where Telegram delivered the code, so the app
//! sends and resends codes itself, offers QR login, and finishes the login the same way
//! grammers' private `complete_login` does.

use crate::types::TelegramService;
use base64::Engine;
use grammers_client::client::PasswordToken;
use grammers_client::peer::User;
use grammers_client::{tl, InvocationError};
use grammers_session::types::{PeerInfo, UpdateState, UpdatesState};
use grammers_session::updates::UpdatesLike;
use grammers_session::Session;
use qrcode::render::svg;
use qrcode::QrCode;
use serde::Serialize;
use std::time::Duration;
use tokio::sync::{mpsc, watch};

/// Telegram's QR login tokens usually expire after 30 seconds.
const DEFAULT_QR_WAIT_SECONDS: u64 = 30;
/// Longer than any real token lifetime; a bigger gap means the local clock is wrong.
const MAX_PLAUSIBLE_QR_SECONDS: i64 = 60;

/// How this build logs in: desktop builds by QR code, mobile builds by phone number and code.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum LoginMethod {
    Qr,
    Phone,
}

impl LoginMethod {
    pub(crate) fn for_platform(mobile: bool) -> Self {
        if mobile {
            Self::Phone
        } else {
            Self::Qr
        }
    }
}

/// Where Telegram delivered the login code (`auth.SentCodeType`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub(crate) enum CodeDelivery {
    App,
    Sms,
    Call,
    FlashCall,
    MissedCall,
    Email { pattern: String },
    SetUpEmailRequired,
    FragmentSms { url: String },
    FirebaseSms,
    SmsWord,
    SmsPhrase,
}

/// How Telegram will send the code if the user asks for it again (`auth.CodeType`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum ResendMethod {
    Sms,
    Call,
    FlashCall,
    MissedCall,
    FragmentSms,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct CodeInfo {
    pub delivery: CodeDelivery,
    pub length: Option<i32>,
    pub resend: Option<ResendMethod>,
    pub timeout: Option<i32>,
}

/// A login code that was sent and is waiting for the user to type it.
#[derive(Debug, Clone)]
pub(crate) struct PendingCode {
    pub phone: String,
    pub phone_code_hash: String,
    pub info: CodeInfo,
}

#[derive(Debug, Clone, Serialize)]
pub(crate) struct QrInfo {
    pub svg: String,
    pub expires: i32,
    /// Login-token update count when this QR code was created; waiting ends once it grows.
    pub generation: u64,
}

pub(crate) enum LoginStep {
    /// Signed in; carries the account phone as Telegram reports it, when available.
    Authorized {
        phone: Option<String>,
    },
    PasswordRequired(PasswordToken),
    CodeSent(PendingCode),
    Qr(QrInfo),
    SignUpRequired,
    PaymentRequired,
}

pub(crate) fn code_info(sent: &tl::types::auth::SentCode) -> CodeInfo {
    use tl::enums::auth::SentCodeType as Type;

    let (delivery, length) = match &sent.r#type {
        Type::App(code) => (CodeDelivery::App, Some(code.length)),
        Type::Sms(code) => (CodeDelivery::Sms, Some(code.length)),
        Type::Call(code) => (CodeDelivery::Call, Some(code.length)),
        Type::FlashCall(_) => (CodeDelivery::FlashCall, None),
        Type::MissedCall(code) => (CodeDelivery::MissedCall, Some(code.length)),
        Type::EmailCode(code) => (
            CodeDelivery::Email {
                pattern: code.email_pattern.clone(),
            },
            Some(code.length),
        ),
        Type::SetUpEmailRequired(_) => (CodeDelivery::SetUpEmailRequired, None),
        Type::FragmentSms(code) => (
            CodeDelivery::FragmentSms {
                url: code.url.clone(),
            },
            Some(code.length),
        ),
        Type::FirebaseSms(code) => (CodeDelivery::FirebaseSms, Some(code.length)),
        Type::SmsWord(_) => (CodeDelivery::SmsWord, None),
        Type::SmsPhrase(_) => (CodeDelivery::SmsPhrase, None),
    };

    CodeInfo {
        delivery,
        length,
        resend: sent.next_type.as_ref().map(resend_method),
        timeout: sent.timeout,
    }
}

fn resend_method(code_type: &tl::enums::auth::CodeType) -> ResendMethod {
    match code_type {
        tl::enums::auth::CodeType::Sms => ResendMethod::Sms,
        tl::enums::auth::CodeType::Call => ResendMethod::Call,
        tl::enums::auth::CodeType::FlashCall => ResendMethod::FlashCall,
        tl::enums::auth::CodeType::MissedCall => ResendMethod::MissedCall,
        tl::enums::auth::CodeType::FragmentSms => ResendMethod::FragmentSms,
    }
}

pub(crate) fn code_sent_message(delivery: &CodeDelivery) -> String {
    match delivery {
        CodeDelivery::App => "Telegram sent the code to your Telegram app on another device. \
             Open the chat named \"Telegram\" there."
            .to_string(),
        CodeDelivery::Sms => "Telegram sent the code by SMS.".to_string(),
        CodeDelivery::Call => "Telegram is calling you with the code.".to_string(),
        CodeDelivery::FlashCall | CodeDelivery::MissedCall => {
            "Telegram is calling you. The code is in the caller's number.".to_string()
        }
        CodeDelivery::Email { pattern } => format!("Telegram sent the code to {pattern}."),
        CodeDelivery::SetUpEmailRequired => "Telegram needs a login email before it sends codes. \
             Add one in the official Telegram app (Settings → Privacy and Security → Login Email), \
             then try again."
            .to_string(),
        CodeDelivery::FragmentSms { url } => {
            format!("Telegram sent the code to Fragment. Open {url} to read it.")
        }
        CodeDelivery::FirebaseSms => "Telegram only sends this code to its official mobile apps, \
             so Dacin can't receive it."
            .to_string(),
        CodeDelivery::SmsWord => "Telegram sent a word by SMS. Enter it to continue.".to_string(),
        CodeDelivery::SmsPhrase => {
            "Telegram sent a phrase by SMS. Enter it to continue.".to_string()
        }
    }
}

pub(crate) fn is_login_token_update(updates: &UpdatesLike) -> bool {
    let is_login_token =
        |update: &tl::enums::Update| matches!(update, tl::enums::Update::LoginToken);

    match updates {
        UpdatesLike::Updates(tl::enums::Updates::UpdateShort(short)) => {
            is_login_token(&short.update)
        }
        UpdatesLike::Updates(tl::enums::Updates::Updates(batch)) => {
            batch.updates.iter().any(is_login_token)
        }
        UpdatesLike::Updates(tl::enums::Updates::Combined(batch)) => {
            batch.updates.iter().any(is_login_token)
        }
        _ => false,
    }
}

/// QR link format used by Telegram's TDLib: unpadded base64url token.
pub(crate) fn qr_login_url(token: &[u8]) -> String {
    format!(
        "tg://login?token={}",
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(token)
    )
}

pub(crate) fn qr_svg(url: &str) -> Result<String, String> {
    let code = QrCode::new(url.as_bytes()).map_err(|e| format!("Could not build QR code: {e}"))?;
    Ok(code
        .render()
        .min_dimensions(240, 240)
        .dark_color(svg::Color("#000000"))
        .light_color(svg::Color("#ffffff"))
        .build())
}

/// Telegram answers 303 with the data center that owns the phone number or login token.
pub(crate) fn migrate_dc(error: &InvocationError) -> Option<i32> {
    match error {
        InvocationError::Rpc(rpc) if rpc.code == 303 => {
            rpc.value.and_then(|dc_id| i32::try_from(dc_id).ok())
        }
        _ => None,
    }
}

pub(crate) fn is_password_required(error: &InvocationError) -> bool {
    error.is("SESSION_PASSWORD_NEEDED")
}

/// Telegram's documented 401 errors meaning the session no longer exists.
/// `SESSION_PASSWORD_NEEDED` is also a 401 but only asks for the 2FA password.
pub(crate) const SESSION_ENDED_ERRORS: [&str; 5] = [
    "AUTH_KEY_UNREGISTERED",
    "AUTH_KEY_INVALID",
    "USER_DEACTIVATED",
    "SESSION_REVOKED",
    "SESSION_EXPIRED",
];

pub(crate) fn is_session_ended(error: &InvocationError) -> bool {
    match error {
        InvocationError::Rpc(rpc) => {
            rpc.code == 401 && SESSION_ENDED_ERRORS.contains(&rpc.name.as_str())
        }
        _ => false,
    }
}

/// Drains the sender pool's update channel and counts `updateLoginToken` updates, so every
/// QR login waiter sees an accepted token, including one that arrives between waits.
pub(crate) async fn watch_login_token_updates(
    mut updates: mpsc::Receiver<UpdatesLike>,
    login_token_updates: watch::Sender<u64>,
) {
    while let Some(update) = updates.recv().await {
        if is_login_token_update(&update) {
            login_token_updates.send_modify(|count| *count += 1);
        }
    }
}

/// Waits until the login-token update count grows past `generation` (the QR code was
/// scanned) or `timeout` passes. Either way the caller asks Telegram for the next step.
pub(crate) async fn wait_for_qr_event(
    mut login_tokens: watch::Receiver<u64>,
    generation: u64,
    timeout: Duration,
) {
    // A timeout or a closed channel both mean "check with Telegram now".
    let _ = tokio::time::timeout(timeout, login_tokens.wait_for(|count| *count > generation)).await;
}

/// Seconds to wait before refreshing a QR token. `expires` comes from Telegram's clock; when the
/// local clock disagrees enough to give an impossible gap, use Telegram's usual 30 seconds.
pub(crate) fn qr_wait_seconds(expires: i64, now: i64) -> u64 {
    match expires - now {
        left @ 1..=MAX_PLAUSIBLE_QR_SECONDS => left.unsigned_abs(),
        _ => DEFAULT_QR_WAIT_SECONDS,
    }
}

pub(crate) async fn send_code(
    service: &TelegramService,
    phone: &str,
    api_id: i32,
    api_hash: &str,
) -> Result<LoginStep, InvocationError> {
    let request = tl::functions::auth::SendCode {
        phone_number: phone.to_string(),
        api_id,
        api_hash: api_hash.to_string(),
        settings: tl::types::CodeSettings {
            allow_flashcall: false,
            current_number: false,
            allow_app_hash: false,
            allow_missed_call: false,
            allow_firebase: false,
            unknown_number: false,
            logout_tokens: None,
            token: None,
            app_sandbox: None,
        }
        .into(),
    };

    let sent = match service.client.invoke(&request).await {
        Ok(sent) => sent,
        Err(error) => match migrate_dc(&error) {
            Some(dc_id) => {
                switch_home_dc(service, dc_id).await?;
                service.client.invoke(&request).await?
            }
            None if is_password_required(&error) => return password_step(service).await,
            None => return Err(error),
        },
    };

    sent_code_step(service, phone, sent).await
}

pub(crate) async fn resend_code(
    service: &TelegramService,
    pending: &PendingCode,
) -> Result<LoginStep, InvocationError> {
    let sent = service
        .client
        .invoke(&tl::functions::auth::ResendCode {
            phone_number: pending.phone.clone(),
            phone_code_hash: pending.phone_code_hash.clone(),
            reason: None,
        })
        .await?;

    sent_code_step(service, &pending.phone, sent).await
}

pub(crate) async fn sign_in(
    service: &TelegramService,
    pending: &PendingCode,
    code: &str,
) -> Result<LoginStep, InvocationError> {
    let request = tl::functions::auth::SignIn {
        phone_number: pending.phone.clone(),
        phone_code_hash: pending.phone_code_hash.clone(),
        phone_code: Some(code.to_string()),
        email_verification: None,
    };

    match service.client.invoke(&request).await {
        Ok(authorization) => finish_authorization(service, authorization).await,
        Err(error) if is_password_required(&error) => password_step(service).await,
        Err(error) => Err(error),
    }
}

pub(crate) async fn export_qr(
    service: &TelegramService,
    api_id: i32,
    api_hash: &str,
) -> Result<LoginStep, InvocationError> {
    let request = tl::functions::auth::ExportLoginToken {
        api_id,
        api_hash: api_hash.to_string(),
        except_ids: Vec::new(),
    };

    let generation = *service.login_token_updates.borrow();
    match service.client.invoke(&request).await {
        Ok(token) => login_token_step(service, token, generation).await,
        Err(error) if is_password_required(&error) => password_step(service).await,
        Err(error) => Err(error),
    }
}

/// Waits until the phone accepts the QR code or the token expires.
pub(crate) async fn wait_for_qr_scan(service: &TelegramService, expires: i32, generation: u64) {
    let wait = qr_wait_seconds(i64::from(expires), jiff::Timestamp::now().as_second());
    wait_for_qr_event(
        service.login_token_updates.subscribe(),
        generation,
        Duration::from_secs(wait),
    )
    .await;
}

async fn sent_code_step(
    service: &TelegramService,
    phone: &str,
    sent: tl::enums::auth::SentCode,
) -> Result<LoginStep, InvocationError> {
    match sent {
        tl::enums::auth::SentCode::Code(code) => Ok(LoginStep::CodeSent(PendingCode {
            phone: phone.to_string(),
            info: code_info(&code),
            phone_code_hash: code.phone_code_hash,
        })),
        tl::enums::auth::SentCode::Success(success) => {
            finish_authorization(service, success.authorization).await
        }
        tl::enums::auth::SentCode::PaymentRequired(_) => Ok(LoginStep::PaymentRequired),
    }
}

async fn login_token_step(
    service: &TelegramService,
    token: tl::enums::auth::LoginToken,
    generation: u64,
) -> Result<LoginStep, InvocationError> {
    match token {
        tl::enums::auth::LoginToken::Token(token) => qr_step(&token, generation),
        tl::enums::auth::LoginToken::Success(success) => {
            finish_authorization(service, success.authorization).await
        }
        tl::enums::auth::LoginToken::MigrateTo(migrate) => {
            switch_home_dc(service, migrate.dc_id).await?;
            let imported = match service
                .client
                .invoke(&tl::functions::auth::ImportLoginToken {
                    token: migrate.token,
                })
                .await
            {
                Ok(imported) => imported,
                Err(error) if is_password_required(&error) => return password_step(service).await,
                Err(error) => return Err(error),
            };
            match imported {
                tl::enums::auth::LoginToken::Token(token) => qr_step(&token, generation),
                tl::enums::auth::LoginToken::Success(success) => {
                    finish_authorization(service, success.authorization).await
                }
                tl::enums::auth::LoginToken::MigrateTo(_) => Err(InvocationError::Session(
                    "Telegram asked to move the QR login to another data center twice".into(),
                )),
            }
        }
    }
}

fn qr_step(
    token: &tl::types::auth::LoginToken,
    generation: u64,
) -> Result<LoginStep, InvocationError> {
    let svg = qr_svg(&qr_login_url(&token.token))
        .map_err(|error| InvocationError::Session(error.into()))?;
    Ok(LoginStep::Qr(QrInfo {
        svg,
        expires: token.expires,
        generation,
    }))
}

async fn password_step(service: &TelegramService) -> Result<LoginStep, InvocationError> {
    let tl::enums::account::Password::Password(password) = service
        .client
        .invoke(&tl::functions::account::GetPassword {})
        .await?;
    Ok(LoginStep::PasswordRequired(PasswordToken::new(password)))
}

async fn finish_authorization(
    service: &TelegramService,
    authorization: tl::enums::auth::Authorization,
) -> Result<LoginStep, InvocationError> {
    match authorization {
        tl::enums::auth::Authorization::Authorization(authorization) => {
            let phone = complete_login(service, authorization).await?;
            Ok(LoginStep::Authorized { phone })
        }
        tl::enums::auth::Authorization::SignUpRequired(_) => Ok(LoginStep::SignUpRequired),
    }
}

/// Mirrors grammers' private `Client::complete_login`: caches the signed-in user and
/// stores the current update state so the session works like one grammers signed in.
/// Returns the account phone as Telegram reports it.
async fn complete_login(
    service: &TelegramService,
    authorization: tl::types::auth::Authorization,
) -> Result<Option<String>, InvocationError> {
    let update_state = service
        .client
        .invoke(&tl::functions::updates::GetState {})
        .await
        .ok();

    let user = User::from_raw(&service.client, authorization.user);
    let user_ref = user
        .to_ref()
        .await
        .map_err(InvocationError::Session)?
        .ok_or_else(|| {
            InvocationError::Session("Telegram did not return the signed-in user".into())
        })?;
    let user_id = user.id().bare_id().ok_or_else(|| {
        InvocationError::Session("Telegram did not return the signed-in user id".into())
    })?;

    service
        .session
        .cache_peer(PeerInfo::User {
            id: user_id,
            auth: Some(user_ref.auth),
            bot: Some(user.is_bot()),
            is_self: Some(true),
        })
        .await
        .map_err(session_error)?;

    if let Some(tl::enums::updates::State::State(state)) = update_state {
        service
            .session
            .set_update_state(UpdateState::All(UpdatesState {
                pts: state.pts,
                qts: state.qts,
                date: state.date,
                seq: state.seq,
                channels: Vec::new(),
            }))
            .await
            .map_err(session_error)?;
    }

    Ok(user.phone().map(str::to_owned))
}

/// Mirrors grammers' `request_login_code` migration: drop the old home connection, then
/// make `dc_id` the session's home data center.
async fn switch_home_dc(service: &TelegramService, dc_id: i32) -> Result<(), InvocationError> {
    let old_dc_id = service.session.home_dc_id().map_err(session_error)?;
    service.pool.disconnect_from_dc(old_dc_id);
    service
        .session
        .set_home_dc_id(dc_id)
        .await
        .map_err(session_error)
}

fn session_error(error: impl std::error::Error + Send + Sync + 'static) -> InvocationError {
    InvocationError::Session(Box::new(error))
}

#[cfg(test)]
mod tests {
    use super::*;
    use grammers_client::sender::RpcError;
    use grammers_client::tl;
    use grammers_client::InvocationError;
    use grammers_session::updates::UpdatesLike;

    fn sent_code(
        kind: tl::enums::auth::SentCodeType,
        next_type: Option<tl::enums::auth::CodeType>,
        timeout: Option<i32>,
    ) -> tl::types::auth::SentCode {
        tl::types::auth::SentCode {
            r#type: kind,
            phone_code_hash: "hash".to_string(),
            next_type,
            timeout,
        }
    }

    fn rpc_error(code: i32, name: &str, value: Option<u32>) -> InvocationError {
        InvocationError::Rpc(RpcError {
            code,
            name: name.to_string(),
            value,
            caused_by: None,
        })
    }

    #[test]
    fn app_code_reports_app_delivery_and_length() {
        let info = code_info(&sent_code(
            tl::enums::auth::SentCodeType::App(tl::types::auth::SentCodeTypeApp { length: 5 }),
            None,
            None,
        ));
        assert_eq!(
            info,
            CodeInfo {
                delivery: CodeDelivery::App,
                length: Some(5),
                resend: None,
                timeout: None,
            }
        );
    }

    #[test]
    fn email_code_keeps_the_masked_email_pattern() {
        let info = code_info(&sent_code(
            tl::enums::auth::SentCodeType::EmailCode(tl::types::auth::SentCodeTypeEmailCode {
                apple_signin_allowed: false,
                google_signin_allowed: false,
                email_pattern: "k***@gmail.com".to_string(),
                length: 6,
                reset_available_period: None,
                reset_pending_date: None,
            }),
            None,
            None,
        ));
        assert_eq!(
            info.delivery,
            CodeDelivery::Email {
                pattern: "k***@gmail.com".to_string()
            }
        );
        assert_eq!(info.length, Some(6));
    }

    #[test]
    fn email_setup_required_sends_no_code() {
        let info = code_info(&sent_code(
            tl::enums::auth::SentCodeType::SetUpEmailRequired(
                tl::types::auth::SentCodeTypeSetUpEmailRequired {
                    apple_signin_allowed: false,
                    google_signin_allowed: false,
                },
            ),
            None,
            None,
        ));
        assert_eq!(info.delivery, CodeDelivery::SetUpEmailRequired);
        assert_eq!(info.length, None);
    }

    #[test]
    fn word_and_phrase_codes_have_no_numeric_length() {
        let word = code_info(&sent_code(
            tl::enums::auth::SentCodeType::SmsWord(tl::types::auth::SentCodeTypeSmsWord {
                beginning: None,
            }),
            None,
            None,
        ));
        let phrase = code_info(&sent_code(
            tl::enums::auth::SentCodeType::SmsPhrase(tl::types::auth::SentCodeTypeSmsPhrase {
                beginning: None,
            }),
            None,
            None,
        ));
        assert_eq!((word.delivery, word.length), (CodeDelivery::SmsWord, None));
        assert_eq!(
            (phrase.delivery, phrase.length),
            (CodeDelivery::SmsPhrase, None)
        );
    }

    #[test]
    fn fragment_code_keeps_the_fragment_url() {
        let info = code_info(&sent_code(
            tl::enums::auth::SentCodeType::FragmentSms(tl::types::auth::SentCodeTypeFragmentSms {
                url: "https://fragment.com/login".to_string(),
                length: 5,
            }),
            None,
            None,
        ));
        assert_eq!(
            info.delivery,
            CodeDelivery::FragmentSms {
                url: "https://fragment.com/login".to_string()
            }
        );
        assert_eq!(info.length, Some(5));
    }

    #[test]
    fn resend_method_and_timeout_are_reported() {
        let info = code_info(&sent_code(
            tl::enums::auth::SentCodeType::Sms(tl::types::auth::SentCodeTypeSms { length: 5 }),
            Some(tl::enums::auth::CodeType::Call),
            Some(60),
        ));
        assert_eq!(info.delivery, CodeDelivery::Sms);
        assert_eq!(info.resend, Some(ResendMethod::Call));
        assert_eq!(info.timeout, Some(60));
    }

    #[test]
    fn code_info_serializes_for_the_frontend() {
        let info = CodeInfo {
            delivery: CodeDelivery::Email {
                pattern: "k***@gmail.com".to_string(),
            },
            length: Some(6),
            resend: Some(ResendMethod::Sms),
            timeout: Some(30),
        };
        assert_eq!(
            serde_json::to_value(info).unwrap(),
            serde_json::json!({
                "delivery": { "kind": "email", "pattern": "k***@gmail.com" },
                "length": 6,
                "resend": "sms",
                "timeout": 30
            })
        );
    }

    #[test]
    fn app_delivery_message_points_to_the_telegram_chat() {
        let message = code_sent_message(&CodeDelivery::App);
        assert!(message.contains("another device"));
        assert!(message.contains("\"Telegram\""));
    }

    #[test]
    fn email_delivery_message_includes_the_masked_email() {
        let message = code_sent_message(&CodeDelivery::Email {
            pattern: "k***@gmail.com".to_string(),
        });
        assert!(message.contains("k***@gmail.com"));
    }

    #[test]
    fn undeliverable_code_messages_do_not_offer_qr_login() {
        // Phone login is only on mobile builds, which have no QR login.
        for delivery in [CodeDelivery::SetUpEmailRequired, CodeDelivery::FirebaseSms] {
            assert!(!code_sent_message(&delivery).contains("QR"));
        }
    }

    #[test]
    fn missing_login_email_message_explains_where_to_add_one() {
        let message = code_sent_message(&CodeDelivery::SetUpEmailRequired);
        assert!(message.contains("Login Email"));
    }

    #[test]
    fn firebase_code_message_says_dacin_cannot_receive_it() {
        let message = code_sent_message(&CodeDelivery::FirebaseSms);
        assert!(message.contains("can't receive"));
    }

    #[test]
    fn desktop_builds_log_in_by_qr_code() {
        assert_eq!(LoginMethod::for_platform(false), LoginMethod::Qr);
    }

    #[test]
    fn mobile_builds_log_in_by_phone_number() {
        assert_eq!(LoginMethod::for_platform(true), LoginMethod::Phone);
    }

    #[test]
    fn login_methods_serialize_for_the_frontend() {
        assert_eq!(serde_json::to_value(LoginMethod::Qr).unwrap(), "qr");
        assert_eq!(serde_json::to_value(LoginMethod::Phone).unwrap(), "phone");
    }

    #[test]
    fn detects_a_login_token_update_sent_alone() {
        let update =
            UpdatesLike::Updates(tl::enums::Updates::UpdateShort(tl::types::UpdateShort {
                update: tl::enums::Update::LoginToken,
                date: 0,
            }));
        assert!(is_login_token_update(&update));
    }

    #[test]
    fn detects_a_login_token_update_inside_a_batch() {
        let update = UpdatesLike::Updates(tl::enums::Updates::Updates(tl::types::Updates {
            updates: vec![tl::enums::Update::LoginToken],
            users: vec![],
            chats: vec![],
            date: 0,
            seq: 0,
        }));
        assert!(is_login_token_update(&update));
    }

    #[test]
    fn ignores_other_updates() {
        assert!(!is_login_token_update(&UpdatesLike::Updates(
            tl::enums::Updates::TooLong
        )));
        assert!(!is_login_token_update(&UpdatesLike::ConnectionClosed));
    }

    fn login_token_update() -> UpdatesLike {
        UpdatesLike::Updates(tl::enums::Updates::UpdateShort(tl::types::UpdateShort {
            update: tl::enums::Update::LoginToken,
            date: 0,
        }))
    }

    // The waits below are 5 seconds long; finishing within 1 second proves an update ended them.
    #[tokio::test]
    async fn every_waiter_wakes_on_one_login_token_update() {
        let (tokens, _) = watch::channel(0u64);
        let first = tokio::spawn(wait_for_qr_event(
            tokens.subscribe(),
            0,
            Duration::from_secs(5),
        ));
        let second = tokio::spawn(wait_for_qr_event(
            tokens.subscribe(),
            0,
            Duration::from_secs(5),
        ));
        tokio::task::yield_now().await;
        tokens.send_modify(|count| *count += 1);

        tokio::time::timeout(Duration::from_secs(1), async {
            first.await.unwrap();
            second.await.unwrap();
        })
        .await
        .expect("waiters should wake right after the update");
    }

    #[tokio::test]
    async fn an_update_before_waiting_is_not_missed() {
        let (tokens, _) = watch::channel(0u64);
        tokens.send_modify(|count| *count += 1);
        tokio::time::timeout(
            Duration::from_secs(1),
            wait_for_qr_event(tokens.subscribe(), 0, Duration::from_secs(5)),
        )
        .await
        .expect("an update sent before waiting should end the wait at once");
    }

    #[tokio::test]
    async fn waiting_stops_at_the_timeout_without_updates() {
        let (tokens, _) = watch::channel(3u64);
        tokio::time::timeout(
            Duration::from_secs(1),
            wait_for_qr_event(tokens.subscribe(), 3, Duration::from_millis(50)),
        )
        .await
        .expect("the wait should end at its own timeout");
    }

    #[test]
    fn qr_wait_uses_the_time_left_on_the_token() {
        assert_eq!(qr_wait_seconds(1_000_025, 1_000_000), 25);
    }

    #[test]
    fn qr_wait_falls_back_to_30_seconds_when_the_clock_looks_wrong() {
        assert_eq!(qr_wait_seconds(1_000_000, 1_000_010), 30);
        assert_eq!(qr_wait_seconds(1_000_000, 1_000_000), 30);
        assert_eq!(qr_wait_seconds(1_003_600, 1_000_000), 30);
    }

    #[tokio::test]
    async fn draining_updates_counts_only_login_token_updates() {
        let (updates_tx, updates_rx) = mpsc::channel(4);
        let (sender, receiver) = watch::channel(0u64);
        let watcher = tokio::spawn(watch_login_token_updates(updates_rx, sender));

        updates_tx
            .send(UpdatesLike::Updates(tl::enums::Updates::TooLong))
            .await
            .unwrap();
        updates_tx.send(login_token_update()).await.unwrap();
        drop(updates_tx);
        watcher.await.unwrap();

        assert_eq!(*receiver.borrow(), 1);
    }

    #[test]
    fn qr_login_url_uses_unpadded_base64url() {
        assert_eq!(qr_login_url(&[0xfb, 0xff]), "tg://login?token=-_8");
    }

    #[test]
    fn qr_svg_renders_an_svg_document() {
        let svg = qr_svg("tg://login?token=abc").unwrap();
        assert!(svg.contains("<svg"));
        assert!(svg.trim_end().ends_with("</svg>"));
    }

    #[test]
    fn migrate_dc_reads_the_target_dc_from_303_errors() {
        assert_eq!(
            migrate_dc(&rpc_error(303, "PHONE_MIGRATE", Some(5))),
            Some(5)
        );
        assert_eq!(
            migrate_dc(&rpc_error(400, "PHONE_NUMBER_INVALID", None)),
            None
        );
    }

    #[test]
    fn recognises_errors_that_mean_the_session_ended() {
        for name in [
            "AUTH_KEY_UNREGISTERED",
            "AUTH_KEY_INVALID",
            "USER_DEACTIVATED",
            "SESSION_REVOKED",
            "SESSION_EXPIRED",
        ] {
            assert!(is_session_ended(&rpc_error(401, name, None)), "{name}");
        }
    }

    #[test]
    fn password_and_other_errors_do_not_end_the_session() {
        assert!(!is_session_ended(&rpc_error(
            401,
            "SESSION_PASSWORD_NEEDED",
            None
        )));
        assert!(!is_session_ended(&rpc_error(
            400,
            "PHONE_CODE_INVALID",
            None
        )));
    }

    #[test]
    fn recognises_when_a_password_is_required() {
        assert!(is_password_required(&rpc_error(
            401,
            "SESSION_PASSWORD_NEEDED",
            None
        )));
        assert!(!is_password_required(&rpc_error(
            400,
            "PHONE_CODE_INVALID",
            None
        )));
    }
}
