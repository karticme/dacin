import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { act, render, screen, within } from "@testing-library/react";
import Hub from "@/app/hub/page";
import { router } from "../../helpers/next";
import { fakeRust } from "../../helpers/tauri";
import { click, settle, type } from "../../helpers/react";
import {
  callsOf,
  hubAnswers,
  item,
  openHub,
  photos,
  shown,
  stubCanvas,
  work,
} from "../../helpers/hub-page";

// Errors the hub logs on purpose, kept out of the output until the test ends.
let errors;
const silenceErrors = () =>
  (errors = spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => errors?.mockRestore());

let restoreCanvas;
beforeEach(() => (restoreCanvas = stubCanvas()));
afterEach(() => restoreCanvas());

// The sidebar shows channels once it has read the saved profile.
const channelButton = (name) => screen.findByRole("button", { name });

// The ⋮ button next to a channel in the sidebar, then one of its menu items.
async function channelMenu(name, action) {
  const row = (await channelButton(name)).closest("li");
  await click(within(row).getAllByRole("button").at(-1));
  await click(await screen.findByRole("menuitem", { name: action }));
}

test("someone who isn't signed in is sent to the login page", async () => {
  const calls = await openHub(
    {},
    { restore_session: { state: "missing_credentials", message: "" } },
  );
  expect(router.visited).toEqual(["/"]);
  expect(callsOf(calls, "list_channels")).toEqual([]);
  expect(screen.queryByText("Channels")).toBeNull();
});

test("a session that can't be restored sends to the login page", async () => {
  const calls = await openHub(
    {},
    { restore_session: () => Promise.reject("no session") },
  );
  expect(router.visited).toEqual(["/"]);
  expect(callsOf(calls, "list_channels")).toEqual([]);
});

test("nothing is asked of Telegram until the session is confirmed", async () => {
  const session = Promise.withResolvers();
  const calls = fakeRust({
    ...hubAnswers(),
    restore_session: () => session.promise,
  });
  render(<Hub />);
  await settle();
  expect(callsOf(calls, "list_channels")).toEqual([]);
  expect(screen.queryByText("Channels")).toBeNull();

  await act(async () => session.resolve({ state: "authorized", message: "" }));
  expect(await screen.findByText("Ada's Dacin")).toBeTruthy();
  // The fast start trusts the saved marker; Telegram confirms it meanwhile.
  expect(callsOf(calls, "confirm_session_ended")).toHaveLength(1);
});

test("the first channel opens with its saved items, then the fresh ones", async () => {
  const fresh = Promise.withResolvers();
  const calls = await openHub(
    { cached: [item("old.txt")] },
    { list_files: () => fresh.promise },
  );
  expect(shown()).toEqual(["old.txt"]);
  expect(callsOf(calls, "get_cached_files")).toEqual([{ channelId: 1 }]);
  const channel = { channelId: 1, accessHash: 11, encrypted: true };
  expect(callsOf(calls, "setup_storage")).toEqual([channel]);
  expect(callsOf(calls, "list_files")).toEqual([channel]);

  await act(async () =>
    fresh.resolve({
      items: [item("old.txt"), item("new.txt")],
      unreadable: 0,
    }),
  );
  await settle();
  expect(shown()).toEqual(["new.txt", "old.txt"]);
});

test("a channel never listed on this device loads before showing anything", async () => {
  const fresh = Promise.withResolvers();
  await openHub({}, { list_files: () => fresh.promise });
  expect(shown()).toEqual([]);
  expect(screen.queryByText("Folder is Empty")).toBeNull();

  await act(async () =>
    fresh.resolve({ items: [item("a.txt")], unreadable: 0 }),
  );
  await settle();
  expect(shown()).toEqual(["a.txt"]);
});

test("a channel without items says its folder is empty", async () => {
  await openHub();
  expect(screen.getByText("Folder is Empty")).toBeTruthy();
  expect(screen.getByText("No files or folders yet.")).toBeTruthy();
});

test("items that couldn't be decrypted are counted in a warning", async () => {
  await openHub({}, { list_files: { items: [item("a.txt")], unreadable: 2 } });
  expect(await screen.findByText("2 items couldn't be decrypted")).toBeTruthy();
  expect(
    screen.getByText("They are still in the channel but aren't shown here."),
  ).toBeTruthy();
  expect(shown()).toEqual(["a.txt"]);
});

test("one item that couldn't be decrypted is named in the singular", async () => {
  await openHub({}, { list_files: { items: [], unreadable: 1 } });
  expect(await screen.findByText("1 item couldn't be decrypted")).toBeTruthy();
});

test("a failed refresh keeps the saved items and says so", async () => {
  silenceErrors();
  await openHub(
    { cached: [item("old.txt")] },
    { list_files: () => Promise.reject("Telegram is unreachable") },
  );
  expect(
    await screen.findByText("Couldn't refresh channel items"),
  ).toBeTruthy();
  expect(screen.getByText("Telegram is unreachable")).toBeTruthy();
  expect(shown()).toEqual(["old.txt"]);
});

test("a channel that can't be loaded at all says so and shows nothing", async () => {
  silenceErrors();
  await openHub({}, { setup_storage: () => Promise.reject("CHANNEL_INVALID") });
  expect(await screen.findByText("Failed to load channel items")).toBeTruthy();
  expect(screen.getByText("CHANNEL_INVALID")).toBeTruthy();
  expect(screen.getByText("Folder is Empty")).toBeTruthy();
});

test("saved items that can't be read don't stop the channel from loading", async () => {
  silenceErrors();
  await openHub(
    { items: [item("a.txt")] },
    { get_cached_files: () => Promise.reject("broken cache") },
  );
  expect(shown()).toEqual(["a.txt"]);
});

test("without channels, none is selected", async () => {
  await openHub({ channels: [] });
  expect(screen.getByText("No Channel Selected")).toBeTruthy();
  expect(await screen.findByText("No channels found.")).toBeTruthy();
});

test("choosing another channel shows its items at its top level", async () => {
  const byChannel = {
    1: [item("trip.txt")],
    2: [item("report.txt", { channelId: 2 })],
  };
  const calls = await openHub(
    { channels: [photos, work] },
    {
      list_files: ({ channelId }) => ({
        items: byChannel[channelId],
        unreadable: 0,
      }),
    },
  );
  await type(screen.getByPlaceholderText("Search items"), "trip");
  await settle();

  await click(await channelButton("Work"));
  await settle(10);
  expect(shown()).toEqual(["report.txt"]);
  expect(callsOf(calls, "list_files").at(-1)).toEqual({
    channelId: 2,
    accessHash: 22,
    encrypted: false,
  });
  // The search was for the other channel.
  expect(screen.getByPlaceholderText("Search items").value).toBe("");
  expect(screen.getByRole("heading", { name: "Work" })).toBeTruthy();
});

test("a channel answering late doesn't replace the one opened since", async () => {
  const slow = Promise.withResolvers();
  await openHub(
    { channels: [photos, work] },
    {
      list_files: ({ channelId }) =>
        channelId === 1
          ? slow.promise
          : { items: [item("report.txt", { channelId: 2 })], unreadable: 0 },
    },
  );
  await click(await channelButton("Work"));
  await settle(10);
  await act(async () =>
    slow.resolve({ items: [item("photo.txt")], unreadable: 0 }),
  );
  await settle();
  expect(shown()).toEqual(["report.txt"]);
});

test("deleting the open channel leaves no channel selected", async () => {
  const calls = await openHub(
    { items: [item("a.txt")] },
    { delete_channel: null },
  );
  await channelMenu("Photos", "Delete");
  await click(screen.getByRole("button", { name: "Delete" }));
  await settle();
  expect(callsOf(calls, "delete_channel")).toEqual([{ channelId: 1 }]);
  expect(screen.getByText("No Channel Selected")).toBeTruthy();
  expect(shown()).toEqual([]);
});

test("renaming the open channel renames the top of its path", async () => {
  await openHub(
    { items: [item("a.txt")] },
    { rename_channel: ({ name }) => ({ ...photos, name }) },
  );
  await channelMenu("Photos", "Rename");
  await type(screen.getByRole("textbox"), "Pictures");
  await click(screen.getByRole("button", { name: "Rename" }));
  await settle(10);
  expect(screen.getByRole("heading", { name: "Pictures" })).toBeTruthy();
  expect(
    within(screen.getByRole("navigation", { name: "breadcrumb" })).getByText(
      "Pictures",
    ),
  ).toBeTruthy();
});

test("coming back online lists the open channel again", async () => {
  let listing = { items: [item("a.txt")], unreadable: 0 };
  const calls = await openHub({}, { list_files: () => listing });
  listing = { items: [item("a.txt"), item("b.txt")], unreadable: 0 };

  await act(async () => window.dispatchEvent(new Event("online")));
  await settle(10);
  expect(callsOf(calls, "list_files")).toHaveLength(2);
  expect(shown()).toEqual(["b.txt", "a.txt"]);
});
