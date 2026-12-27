mod auth;
mod channels;
pub(crate) mod crypto;
mod files;
#[cfg(test)]
mod live_tests;
mod login;
mod types;
pub(crate) mod util;

use dotenvy::dotenv;
use tauri::{DragDropEvent, Manager, WindowEvent};

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !util::is_allowed_external_url(&url) {
        return Err("Only https links can be opened.".to_string());
    }
    open::that(&url).map_err(|e| format!("Failed to open URL: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = dotenv();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(types::TelegramState::new())
        .manage(files::upload::DroppedFiles::default())
        // A drop on the window's own page comes as a window event, not a webview one. Tauri tells
        // the page first, but on this same thread, so these are kept before it can ask for them.
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                window
                    .state::<files::upload::DroppedFiles>()
                    .set(paths.clone());
            }
        })
        .setup(|app| {
            util::init_app_dirs(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            auth::set_credentials,
            auth::start_auth,
            auth::submit_code,
            auth::resend_code,
            auth::login_method,
            auth::start_qr_login,
            auth::wait_qr_login,
            auth::check_password,
            auth::get_profile,
            auth::restore_session,
            auth::sign_out,
            auth::confirm_session_ended,
            channels::commands::get_cached_channels,
            channels::commands::create_channel,
            channels::commands::list_channels,
            channels::commands::rename_channel,
            channels::commands::delete_channel,
            files::storage::setup_storage,
            files::storage::get_cached_files,
            files::storage::list_files,
            files::commands::create_folder,
            files::commands::rename_item,
            files::commands::delete_item,
            files::commands::move_items,
            files::upload::upload_files,
            files::upload::upload_dropped,
            files::upload::forget_dropped,
            files::download::download_files,
            files::download::open_file,
            files::transfer::cancel_transfer,
            files::thumbnail::get_thumbnail,
            files::thumbnail::get_thumbnail_source,
            files::thumbnail::get_upload_source,
            files::thumbnail::save_thumbnail,
            open_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_link_that_is_not_https_is_refused_before_anything_opens() {
        for url in [
            "http://example.com",
            "file:///etc/passwd",
            "tg://resolve?domain=dacin",
        ] {
            assert_eq!(
                open_url(url.to_string()),
                Err("Only https links can be opened.".to_string()),
                "{url}"
            );
        }
    }
}
