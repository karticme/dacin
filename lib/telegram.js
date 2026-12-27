import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core";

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

function invokeWithTimeout(command, args, timeoutMs) {
  let timeoutId;

  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(`${command} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  const commandCall =
    args === undefined ? invoke(command) : invoke(command, args);

  return Promise.race([commandCall, timeout]).finally(() => {
    clearTimeout(timeoutId);
  });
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

// Opens the file picker and uploads the chosen files. `onTransfer` gets each upload again whenever
// its status changes: queued, running (with percent), done (with item), cancelled or failed.
export async function uploadFiles(
  channelId,
  accessHash,
  parentId,
  encrypted,
  onTransfer,
) {
  return invoke("upload_files", {
    channelId,
    accessHash,
    parentId,
    encrypted,
    onEvent: new Channel(onTransfer),
  });
}

// Uploads the files just dropped onto the window into the folder; `onTransfer` works as in
// `uploadFiles`. Resolves to how many dropped folders were skipped, before the uploads end.
export async function uploadDropped(
  channelId,
  accessHash,
  parentId,
  encrypted,
  onTransfer,
) {
  return invoke("upload_dropped", {
    channelId,
    accessHash,
    parentId,
    encrypted,
    onEvent: new Channel(onTransfer),
  });
}

// Forgets the files just dropped onto the window, for a drop that isn't uploaded.
export async function forgetDropped() {
  return invoke("forget_dropped");
}

// Asks where to save one file, or a folder for several, and downloads them there in this order;
// `onTransfer` works as in `uploadFiles`.
export async function downloadFiles(
  channelId,
  accessHash,
  messageIds,
  onTransfer,
) {
  return invoke("download_files", {
    channelId,
    accessHash,
    messageIds,
    onEvent: new Channel(onTransfer),
  });
}

// Opens a file in its default app. `onTransfer` is only called when it has to be downloaded first.
export async function openFile(channelId, accessHash, messageId, onTransfer) {
  return invoke("open_file", {
    channelId,
    accessHash,
    messageId,
    onEvent: new Channel(onTransfer),
  });
}

export async function cancelTransfer(id) {
  return invoke("cancel_transfer", { id });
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

// Moves items into a folder, or to the top level when `parentId` is empty. Returns the moved items.
export async function moveItems(
  channelId,
  accessHash,
  messageIds,
  parentId,
  encrypted,
) {
  return invoke("move_items", {
    channelId,
    accessHash,
    messageIds,
    parentId,
    encrypted,
  });
}

// Deletes a file, or a folder with everything inside it. Returns the ids of the deleted items.
export async function deleteItem(channelId, accessHash, messageId, encrypted) {
  return invoke("delete_item", {
    channelId,
    accessHash,
    messageId,
    encrypted,
  });
}

export async function openUrl(url) {
  return invoke("open_url", { url });
}

// The path of a file's saved thumbnail: null when none was made yet, "" when it can't have one.
export async function getThumbnail(channelId, documentId) {
  return invoke("get_thumbnail", { channelId, documentId });
}

// The path of a file's contents to draw a thumbnail from, downloaded first if they aren't on this
// device; null when that would be too much to download. End it with `saveThumbnail`.
export async function getThumbnailSource(channelId, accessHash, messageId) {
  return invoke("get_thumbnail_source", { channelId, accessHash, messageId });
}

// The path of a file that is being uploaded, or null once the upload ended.
export async function getUploadSource(transferId) {
  return invoke("get_upload_source", { id: transferId });
}

// `image` is base64; an empty one marks a file that can't have a thumbnail.
export async function saveThumbnail(channelId, documentId, image) {
  return invoke("save_thumbnail", { channelId, documentId, image });
}
