import { render, screen } from "@testing-library/react";
import { ToastProvider } from "@/components/ui/toast";
import Hub from "@/app/hub/page";
import { fakeRust } from "./tauri";
import { settle } from "./react";
import { stubTextCanvas } from "./canvas";

/** Channels as Rust lists them (`ChannelEntry`). */
export const photos = {
  name: "Photos",
  channel_id: 1,
  access_hash: 11,
  encrypted: true,
};
export const work = {
  name: "Work",
  channel_id: 2,
  access_hash: 22,
  encrypted: false,
};

/**
 * An item as Rust sends it (`FileItem`). A file unless `itemType` says otherwise; its message id
 * comes from `id` so the newest is the last made.
 */
let nextMessageId = 100;
export function item(id, fields = {}) {
  const messageId = fields.messageId ?? nextMessageId++;
  const folder = fields.itemType === "folder";
  return {
    id,
    name: id,
    itemType: "file",
    mimeType: folder ? "" : "text/plain",
    size: folder ? 0 : 1024,
    parentId: "",
    channelId: photos.channel_id,
    messageId,
    documentMessageId: folder ? null : messageId + 1,
    createdAt: "2026-01-02T03:04:05Z",
    updatedAt: "2026-01-02T03:04:05Z",
    encryptedFileKey: null,
    ...fields,
  };
}
export const folder = (id, fields = {}) =>
  item(id, { itemType: "folder", ...fields });

/** What Rust answers when nothing else is said: a signed-in user with the Photos channel. */
export function hubAnswers({
  channels = [photos],
  items = [],
  cached = null,
} = {}) {
  return {
    restore_session: { state: "authorized", message: "" },
    confirm_session_ended: false,
    forget_dropped: null,
    get_profile: { id: 7, fullName: "Ada Lovelace", firstName: "Ada" },
    get_cached_channels: [],
    list_channels: channels,
    get_cached_files: cached,
    setup_storage: null,
    list_files: { items, unreadable: 0 },
  };
}

/**
 * Opens the hub as the app does (with its toasts) on a Rust that answers `answers` on top of
 * `hubAnswers(options)`, and waits for the first channel to load. Returns the calls made to Rust.
 */
export async function openHub(options = {}, answers = {}) {
  const calls = fakeRust({ ...hubAnswers(options), ...answers });
  render(
    <ToastProvider>
      <Hub />
    </ToastProvider>,
  );
  await settle(10);
  // The sidebar loads the profile last; waiting for it keeps its calls to Rust inside the test.
  if (screen.queryByText("Channels")) await screen.findByText("Ada's Dacin");
  return calls;
}

/** Grid view fits names with a canvas, which happy-dom lacks: here every name fits. Returns what
 * takes it away again. */
export const stubCanvas = () => stubTextCanvas();

/** The calls of `cmd`, by their arguments. */
export const callsOf = (calls, cmd) =>
  calls.filter((call) => call.cmd === cmd).map((call) => call.args);

/** The ids of the items shown, in their order, also while a menu or dialog hides them from screen readers. */
export const shown = () =>
  screen
    .queryAllByRole("option", { hidden: true })
    .map((option) => option.dataset.itemId);

/** The shown item with `id`. Names may be shortened on screen, ids aren't. */
export const option = (id) =>
  document.querySelector(`[role="option"][data-item-id="${id}"]`);

/** The transfers sheet, named after what its transfers do; toasts are dialogs too. */
export const transfersSheet = () =>
  screen.queryByRole("dialog", {
    name: /^(Transfers|Uploading|Downloading|Transferring)$/,
  });
