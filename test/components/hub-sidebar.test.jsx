import { expect, spyOn, test } from "bun:test";
import { act, render, screen, within } from "@testing-library/react";
import HubSidebar from "@/components/hub-sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ToastProvider } from "@/components/ui/toast";
import { getProfile } from "@/lib/profile";
import { router } from "../helpers/next";
import { fakeRust } from "../helpers/tauri";
import { click, settle, type } from "../helpers/react";

const work = { channel_id: 1, name: "Work", encrypted: true };
const archive = { channel_id: 2, name: "archive", encrypted: false };
const ada = {
  firstName: "Ada",
  fullName: "Ada Lovelace",
  username: "ada",
  phone: "15550100",
  photoBytes: [],
};

// The sidebar as the hub shows it. `rust` adds to or replaces the default answers.
async function renderSidebar({ rust = {}, ...props } = {}) {
  const calls = fakeRust({
    get_profile: ada,
    get_cached_channels: [],
    list_channels: [work],
    ...rust,
  });
  const changes = [];
  const view = render(
    <ToastProvider>
      <SidebarProvider>
        <HubSidebar
          onChannelChange={(channel) => changes.push(channel)}
          {...props}
        />
      </SidebarProvider>
    </ToastProvider>,
  );
  await settle(20);
  return { calls, changes, ...view };
}

// The full name is drawn in two parts, so its paragraph is looked for.
const fullName = (name) =>
  screen.getByText(
    (_, element) => element.tagName === "P" && element.textContent === name,
  );
const calledWith = (calls, command) =>
  calls.filter(({ cmd }) => cmd === command).map(({ args }) => args);
const channel = (name) => screen.getByRole("button", { name });
const channelNames = () =>
  [
    ...document.querySelectorAll(
      '[data-slot="sidebar-content"] [data-sidebar="menu-button"]',
    ),
  ].map((button) => button.textContent.trim());
const isActive = (name) => channel(name).dataset.active === "true";
const addChannelButton = () =>
  document.querySelector('[data-sidebar="group-action"]');

// A channel's own menu, behind the button beside it.
async function channelMenu(name, item) {
  const [, more] = within(channel(name).closest("li")).getAllByRole("button");
  await click(more);
  await click(screen.getByRole("menuitem", { name: item }));
}

// The settings menu at the bottom of the sidebar.
async function settingsMenu() {
  await click(
    document.querySelector(
      '[data-slot="sidebar-footer"] [aria-haspopup="menu"]',
    ),
  );
  return screen.getByRole("menu");
}

// A promise for Rust to answer when the test says so.
function later() {
  let resolve;
  const promise = new Promise((done) => (resolve = done));
  return { promise, resolve };
}

test("the user's name shows once the profile is fetched, and it is saved here", async () => {
  const { calls } = await renderSidebar();
  expect(screen.getByText("Ada's Dacin")).toBeTruthy();
  expect(fullName("Ada Lovelace")).toBeTruthy();
  expect(screen.getByText("@ada")).toBeTruthy();
  expect(calledWith(calls, "get_profile")).toHaveLength(1);
  expect(await getProfile()).toMatchObject({ fullName: "Ada Lovelace" });
});

test("a profile saved on this device shows without asking Telegram", async () => {
  const { unmount } = await renderSidebar();
  // The hub is left and opened again.
  unmount();
  const { calls } = await renderSidebar({ rust: { get_profile: undefined } });
  expect(screen.getByText("Ada's Dacin")).toBeTruthy();
  expect(calledWith(calls, "get_profile")).toEqual([]);
});

test("without a profile the sidebar is a Dacin user's, with a Settings button", async () => {
  const error = spyOn(console, "error").mockImplementation(() => {});
  try {
    await renderSidebar({
      rust: { get_profile: () => Promise.reject("offline") },
    });
    expect(screen.getByText("Dacin User")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Settings" })).toBeTruthy();
    expect(error).toHaveBeenCalledWith("[profile] loading failed:", "offline");
  } finally {
    error.mockRestore();
  }
});

test("the channels saved here show at once, then Telegram's, and the first one opens", async () => {
  const fresh = later();
  const { changes } = await renderSidebar({
    rust: { get_cached_channels: [work], list_channels: () => fresh.promise },
  });
  expect(channelNames()).toEqual(["Work"]);
  expect(changes).toEqual([work]);
  await act(async () => fresh.resolve([archive, work]));
  await settle();
  expect(channelNames()).toEqual(["archive", "Work"]);
  // The open channel is still there, so it stays open.
  expect(changes).toEqual([work]);
  expect(isActive("Work")).toBe(true);
});

test("the channel the hub has open stays open", async () => {
  const { changes } = await renderSidebar({
    activeChannelId: 2,
    rust: { list_channels: [work, archive] },
  });
  expect(changes).toEqual([]);
  expect(isActive("archive")).toBe(true);
  expect(isActive("Work")).toBe(false);
});

test("an open channel that is gone gives way to the first one", async () => {
  const { changes } = await renderSidebar({ activeChannelId: 9 });
  expect(changes).toEqual([work]);
});

test("without channels there is nothing to open", async () => {
  const { changes } = await renderSidebar({
    activeChannelId: 1,
    rust: { list_channels: [] },
  });
  expect(screen.getByText("No channels found.")).toBeTruthy();
  expect(changes).toEqual([null]);
});

test("a channel list that can't be fetched shows why", async () => {
  await renderSidebar({
    rust: { list_channels: () => Promise.reject("FLOOD_WAIT_30") },
  });
  expect(screen.getByText("FLOOD_WAIT_30")).toBeTruthy();
});

test("the channels are fetched again when the connection is back", async () => {
  const { calls } = await renderSidebar();
  await act(async () => window.dispatchEvent(new Event("online")));
  await settle();
  expect(calledWith(calls, "list_channels")).toHaveLength(2);
});

test("clicking a channel opens it", async () => {
  const { changes } = await renderSidebar({
    rust: { list_channels: [archive, work] },
  });
  await click(channel("Work"));
  expect(changes).toEqual([archive, work]);
  expect(isActive("Work")).toBe(true);
});

test("a new channel is created, put in order and opened", async () => {
  const bravo = { channel_id: 3, name: "Bravo", encrypted: false };
  const { calls, changes } = await renderSidebar({
    rust: { create_channel: bravo },
  });
  await click(addChannelButton());
  await type(screen.getByPlaceholderText("Personal"), "Bravo");
  await click(screen.getByText("Encrypt files"));
  await click(screen.getByRole("button", { name: "Create" }));
  await settle(10);
  expect(calledWith(calls, "create_channel")).toEqual([
    { name: "Bravo", encrypted: false },
  ]);
  expect(channelNames()).toEqual(["Bravo", "Work"]);
  expect(changes.at(-1)).toEqual(bravo);
  expect(screen.getByText("Channel created")).toBeTruthy();
  expect(screen.getByText("Bravo : Channel isn't encrypted.")).toBeTruthy();
});

test("a channel is renamed from its menu, and the open one follows", async () => {
  const zeta = { ...work, name: "Zeta" };
  const { calls, changes } = await renderSidebar({
    rust: { list_channels: [archive, work], rename_channel: zeta },
  });
  await click(channel("Work"));
  await channelMenu("Work", "Rename");
  expect(screen.getByRole("dialog", { name: "Rename Channel" })).toBeTruthy();
  expect(screen.getByText("This channel is Encrypted.")).toBeTruthy();
  await type(screen.getByRole("textbox"), "Zeta");
  await click(screen.getByRole("button", { name: "Rename" }));
  await settle(10);
  expect(calledWith(calls, "rename_channel")).toEqual([
    { channelId: 1, name: "Zeta" },
  ]);
  expect(channelNames()).toEqual(["archive", "Zeta"]);
  expect(changes.at(-1)).toEqual(zeta);
  expect(screen.getByText("Work -> Zeta")).toBeTruthy();
});

test("renaming a channel that isn't open leaves the open one", async () => {
  const zeta = { ...work, name: "Zeta" };
  const { changes } = await renderSidebar({
    rust: { list_channels: [archive, work], rename_channel: zeta },
  });
  await channelMenu("Work", "Rename");
  await type(screen.getByRole("textbox"), "Zeta");
  await click(screen.getByRole("button", { name: "Rename" }));
  await settle(10);
  expect(changes).toEqual([archive]);
  expect(isActive("archive")).toBe(true);
});

test("a channel is deleted from its menu, closing it when it was open", async () => {
  const { calls, changes } = await renderSidebar({
    rust: { list_channels: [work, archive], delete_channel: null },
  });
  await channelMenu("Work", "Delete");
  const dialog = screen.getByRole("dialog", { name: "Delete Channel" });
  expect(dialog.textContent).toContain("delete Work ?");
  await click(within(dialog).getByRole("button", { name: "Delete" }));
  await settle(10);
  expect(calledWith(calls, "delete_channel")).toEqual([{ channelId: 1 }]);
  expect(channelNames()).toEqual(["archive"]);
  expect(changes).toEqual([work, null]);
  expect(screen.getByText("Work channel deleted.")).toBeTruthy();
});

test("a channel Telegram won't create isn't added, saying why", async () => {
  await renderSidebar({
    rust: { create_channel: () => Promise.reject("CHANNELS_TOO_MUCH") },
  });
  await click(addChannelButton());
  await type(screen.getByPlaceholderText("Personal"), "Bravo");
  await click(screen.getByRole("button", { name: "Create" }));
  await settle(10);
  expect(screen.getByText("Failed to create channel")).toBeTruthy();
  expect(screen.getByText("CHANNELS_TOO_MUCH")).toBeTruthy();
  expect(channelNames()).toEqual(["Work"]);
});

test("a channel Telegram won't rename keeps its name, saying why", async () => {
  await renderSidebar({
    rust: { rename_channel: () => Promise.reject("CHAT_TITLE_EMPTY") },
  });
  await channelMenu("Work", "Rename");
  await type(screen.getByRole("textbox"), "Zeta");
  await click(screen.getByRole("button", { name: "Rename" }));
  await settle(10);
  expect(screen.getByText("Failed to rename channel")).toBeTruthy();
  expect(screen.getByText("CHAT_TITLE_EMPTY")).toBeTruthy();
  expect(channelNames()).toEqual(["Work"]);
});

test("a channel Telegram won't delete stays, saying why", async () => {
  await renderSidebar({
    rust: { delete_channel: () => Promise.reject("CHAT_ADMIN_REQUIRED") },
  });
  await channelMenu("Work", "Delete");
  const dialog = screen.getByRole("dialog", { name: "Delete Channel" });
  await click(within(dialog).getByRole("button", { name: "Delete" }));
  await settle(10);
  expect(screen.getByText("Failed to delete channel")).toBeTruthy();
  expect(screen.getByText("CHAT_ADMIN_REQUIRED")).toBeTruthy();
  expect(channelNames()).toEqual(["Work"]);
});

test("the icon-only buttons are named for screen readers", async () => {
  await renderSidebar();
  await screen.findByText("Ada's Dacin");
  expect(screen.getByRole("button", { name: "Settings" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Options for Work" })).toBeTruthy();
});

test("the settings show the phone number", async () => {
  await renderSidebar();
  expect((await settingsMenu()).textContent).toContain("+15550100");
});

test("logging out signs out, forgets the profile and opens the login page", async () => {
  const { calls } = await renderSidebar({ rust: { sign_out: null } });
  await settingsMenu();
  await click(screen.getByRole("menuitem", { name: "Logout" }));
  await settle(20);
  expect(calledWith(calls, "sign_out")).toHaveLength(1);
  expect(await getProfile()).toBeNull();
  expect(router.visited).toEqual(["/"]);
});

test("a logout that fails stays, saying why", async () => {
  await renderSidebar({
    rust: { sign_out: () => Promise.reject("no network") },
  });
  await settingsMenu();
  await click(screen.getByRole("menuitem", { name: "Logout" }));
  await settle(20);
  expect(screen.getByText("Could not log out")).toBeTruthy();
  expect(screen.getByText("no network")).toBeTruthy();
  expect(router.visited).toEqual([]);
});

test("the shortcuts open from the settings and with their own shortcut", async () => {
  await renderSidebar();
  await settingsMenu();
  await click(screen.getByRole("menuitem", { name: /Shortcuts/ }));
  expect(screen.getByRole("dialog", { name: "Shortcuts" })).toBeTruthy();
  await click(screen.getByRole("button", { name: "Close" }));
  await settle(20);
  expect(screen.queryByRole("dialog")).toBeNull();
  await act(async () =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "/", ctrlKey: true, shiftKey: true }),
    ),
  );
  await settle();
  expect(screen.getByRole("dialog", { name: "Shortcuts" })).toBeTruthy();
});

test("transfers show at the bottom with how many ended, and open on a click", async () => {
  const opened = [];
  await renderSidebar({
    transfers: [
      {
        id: "t1",
        kind: "upload",
        name: "a.png",
        size: 1,
        status: "running",
        percent: 5,
      },
      { id: "t2", kind: "upload", name: "b.png", size: 1, status: "done" },
    ],
    transfersOpen: false,
    onTransfersOpenChange: (open) => opened.push(open),
  });
  const row = screen.getByText("Uploading").closest("li");
  expect(row.textContent).toBe("Uploading1/2");
  await click(screen.getByText("Uploading"));
  expect(opened).toEqual([true]);
});

test("without transfers there is no transfers row", async () => {
  await renderSidebar();
  expect(screen.queryByText("Transfers")).toBeNull();
});

test("uploads and folders wait for an open channel that has loaded", async () => {
  for (const [props, disabled] of [
    [{}, true],
    [{ activeChannel: work, channelLoading: true }, true],
    [{ activeChannel: work }, false],
  ]) {
    const { unmount } = await renderSidebar(props);
    const [upload, folder] = screen.getAllByRole("button");
    expect([upload.disabled, folder.disabled]).toEqual([disabled, disabled]);
    unmount();
  }
});
