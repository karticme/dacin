import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

const DEFAULT_SESSION_TIMEOUT_MS = 3000;

// Telegram's documented 401 errors meaning the session no longer exists.
// Mirrors `SESSION_ENDED_ERRORS` in src-tauri/src/login.rs.
const SESSION_ENDED_ERRORS = [
  "AUTH_KEY_UNREGISTERED",
  "AUTH_KEY_INVALID",
  "USER_DEACTIVATED",
  "SESSION_REVOKED",
  "SESSION_EXPIRED",
];

// Query string the login page reads to explain why the user was signed out.
export const SESSION_ENDED_SEARCH = "?session=ended";

// Only a hint: error text can contain user-supplied text such as channel names,
// so a match is always confirmed with Telegram before anything is cleared.
function mentionsSessionEnded(error) {
  const message = String(error ?? "");
  return SESSION_ENDED_ERRORS.some((name) => message.includes(name));
}

let sessionCheck = null;

// Asks Telegram (through Rust) whether the session really ended; Rust clears local
// account data when it did. Concurrent failing calls share one check.
function confirmSessionEnded() {
  sessionCheck ??= tauriInvoke("confirm_session_ended")
    .catch((error) => {
      console.error("[session] confirm_session_ended failed:", error);
      return false;
    })
    .finally(() => {
      sessionCheck = null;
    });
  return sessionCheck;
}

function openLoginAfterSessionEnded() {
  window.location.replace(`/${SESSION_ENDED_SEARCH}`);
}

// Background check with Telegram, used by the hub after the fast marker-based startup.
export async function verifySession() {
  if (await confirmSessionEnded()) openLoginAfterSessionEnded();
}

// Every Tauri call goes through here. The original error is thrown right away; when it
// hints that the session ended, Telegram is asked in the background and, if it confirms,
// the login screen opens.
async function invoke(command, args) {
  try {
    return args === undefined
      ? await tauriInvoke(command)
      : await tauriInvoke(command, args);
  } catch (error) {
    if (mentionsSessionEnded(error)) verifySession();
    throw error;
  }
}

class TauriInvokeTimeoutError extends Error {
  constructor(command, timeoutMs) {
    super(`${command} timed out after ${timeoutMs}ms`);
    this.name = "TauriInvokeTimeoutError";
  }
}

function invokeWithTimeout(command, args, timeoutMs) {
  let timeoutId;

  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new TauriInvokeTimeoutError(command, timeoutMs));
    }, timeoutMs);
  });

  const commandCall =
    args === undefined ? invoke(command) : invoke(command, args);

  return Promise.race([commandCall, timeout]).finally(() => {
    clearTimeout(timeoutId);
  });
}

export function isTauriInvokeTimeout(error) {
  return error instanceof TauriInvokeTimeoutError;
}

export async function setCredentials(phone) {
  return invoke("set_credentials", { phone });
}

export async function startAuth() {
  return invoke("start_auth");
}

export async function resendCode() {
  return invoke("resend_code");
}

export async function submitCode(code) {
  return invoke("submit_code", { code });
}

// "qr" on desktop builds, "phone" on mobile builds.
export async function getLoginMethod() {
  return invoke("login_method");
}

export async function startQrLogin() {
  return invoke("start_qr_login");
}

export async function waitQrLogin(expires, generation) {
  return invoke("wait_qr_login", { expires, generation });
}

export async function checkPassword(password) {
  return invoke("check_password", { password });
}

export async function isAuthorized() {
  return invoke("is_authorized");
}

export async function fetchTelegramProfile() {
  return invoke("get_profile");
}

export async function restoreSession(options = {}) {
  const timeoutMs = options.timeoutMs ?? DEFAULT_SESSION_TIMEOUT_MS;
  return invokeWithTimeout("restore_session", undefined, timeoutMs);
}

export async function signOut() {
  return invoke("sign_out");
}

export async function createChannel(name, encrypted = true) {
  return invoke("create_channel", { name, encrypted });
}

export async function getCachedChannels() {
  return invoke("get_cached_channels");
}

export async function listChannels() {
  return invoke("list_channels");
}

export async function renameChannel(channelId, name) {
  return invoke("rename_channel", { channelId, name });
}

export async function deleteChannel(channelId) {
  return invoke("delete_channel", { channelId });
}

export async function setupStorage(channelId, accessHash, encrypted) {
  return invoke("setup_storage", { channelId, accessHash, encrypted });
}

export async function isStorageReady() {
  return invoke("is_storage_ready");
}

// The channel's items as last saved on this device, or null if it was never listed here.
export async function getCachedFiles(channelId) {
  return invoke("get_cached_files", { channelId });
}

export async function listFiles(channelId, accessHash, encrypted) {
  return invoke("list_files", { channelId, accessHash, encrypted });
}

export async function createFolder(
  channelId,
  accessHash,
  name,
  parentId = "",
  encrypted = false,
) {
  return invoke("create_folder", {
    channelId,
    accessHash,
    name,
    parentId,
    encrypted,
  });
}

export async function uploadFile(name, dataBase64, parentId) {
  return invoke("upload_file", { name, dataBase64, parentId });
}

export async function uploadFileFromPath(name, path, parentId) {
  return invoke("upload_file_from_path", { name, path, parentId });
}

export async function cancelUpload() {
  return invoke("cancel_upload");
}

export async function onUploadProgress(callback) {
  return listen("upload-progress", (event) => {
    callback(event.payload);
  });
}

export async function renameItem(
  channelId,
  accessHash,
  messageId,
  newName,
  encrypted = false,
) {
  return invoke("rename_item", {
    channelId,
    accessHash,
    messageId,
    newName,
    encrypted,
  });
}

export async function deleteItem(channelId, accessHash, messageId) {
  return invoke("delete_item", { channelId, accessHash, messageId });
}

export async function saveFileTo(messageId, destPath, downloadId) {
  return invoke("save_file_to", { messageId, destPath, downloadId });
}

export async function cacheAndOpenFile(messageId) {
  return invoke("cache_and_open_file", { messageId });
}

export async function getFileData(messageId) {
  return invoke("get_file_data", { messageId });
}

export async function cleanFileCache() {
  return invoke("clean_file_cache");
}

export async function downloadFolder(folderId, destPath, downloadId) {
  return invoke("download_folder", { folderId, destPath, downloadId });
}

export async function onDownloadProgress(callback) {
  return listen("download-progress", (event) => {
    callback(event.payload);
  });
}

export async function createDacin(name) {
  return invoke("create_dacin", { name });
}

export async function switchDacin(name) {
  return invoke("switch_dacin", { name });
}

export async function openUrl(url) {
  return invoke("open_url", { url });
}

export async function renameDacin(oldName, newName) {
  return invoke("rename_dacin", { oldName, newName });
}

export async function deleteDacin(name) {
  return invoke("delete_dacin", { name });
}

export async function listDacinChannels() {
  return invoke("list_dacin_channels");
}

export async function getCachedDacinList() {
  return invoke("get_cached_dacin_list");
}

export async function getCachedThumbnail(fileId) {
  return invoke("get_cached_thumbnail", { fileId });
}

export async function cacheThumbnail(fileId, thumbData) {
  return invoke("cache_thumbnail", { fileId, thumbData });
}
