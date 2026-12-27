import {
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  spyOn,
  test,
} from "bun:test";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { mockConvertFileSrc } from "@tauri-apps/api/mocks";
import { router } from "../../helpers/next";
import { sendToChannel } from "../../helpers/tauri";
import { click, settle } from "../../helpers/react";
import {
  callsOf,
  folder,
  item,
  openHub,
  option,
  shown,
  stubCanvas,
  transfersSheet,
} from "../../helpers/hub-page";

// Errors the hub logs on purpose, kept out of the output until the test ends.
let errors;
const silenceErrors = () =>
  (errors = spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => errors?.mockRestore());

let restoreCanvas;
beforeEach(() => (restoreCanvas = stubCanvas()));
afterEach(() => {
  jest.useRealTimers();
  restoreCanvas();
});

const channel = { channelId: 1, accessHash: 11 };
const transfer = (fields) => ({
  id: "t1",
  name: "a.txt",
  size: 1024,
  ...fields,
});

async function send(onEvent, message) {
  await act(async () => sendToChannel(onEvent, message));
  await settle();
}

async function menu(id, action) {
  await act(async () => fireEvent.contextMenu(option(id)));
  await settle();
  await click(await screen.findByRole("menuitem", { name: action }));
}

async function press(key, keys = {}) {
  await act(async () => fireEvent.keyDown(document.body, { key, ...keys }));
  await settle();
}

async function select(...ids) {
  for (const [index, id] of ids.entries()) {
    await act(async () => fireEvent.click(option(id), { ctrlKey: index > 0 }));
  }
  await settle();
}

async function openItem(id) {
  await act(async () => fireEvent.doubleClick(option(id)));
  await settle();
}

const sheet = transfersSheet;
// The sidebar's button for the transfers, named after what they do.
const transfersButton = (name) => screen.queryByRole("button", { name });
const hasLoader = (id) => option(id).querySelector("svg") !== null;

describe("downloading", () => {
  test("a file is downloaded from its menu and followed in the sidebar", async () => {
    const a = item("a.txt");
    const calls = await openHub({ items: [a] }, { download_files: null });
    await menu("a.txt", "Download");
    const [args] = callsOf(calls, "download_files");
    expect(args).toMatchObject({ ...channel, messageIds: [a.messageId] });

    await send(args.onEvent, transfer({ status: "queued" }));
    // Unlike uploads, downloads don't open the sheet by themselves.
    expect(sheet()).toBeNull();
    await click(transfersButton("Downloading"));
    expect(within(sheet()).getByText("a.txt")).toBeTruthy();

    await send(args.onEvent, transfer({ status: "running", percent: 25 }));
    expect(within(sheet()).getByText("25%")).toBeTruthy();
    await send(args.onEvent, transfer({ status: "done" }));
    expect(within(sheet()).getByText("Downloaded")).toBeTruthy();
  });

  test("the selected files are downloaded together, without the folders", async () => {
    const a = item("a.txt");
    const b = item("b.txt");
    const calls = await openHub(
      { items: [a, b, folder("Trips")] },
      { download_files: null },
    );
    await select("b.txt", "a.txt", "Trips");
    await menu("a.txt", "Download 2 files");
    expect(callsOf(calls, "download_files")[0].messageIds).toEqual([
      b.messageId,
      a.messageId,
    ]);
  });

  test("Ctrl+D downloads the selected file", async () => {
    const a = item("a.txt");
    const calls = await openHub({ items: [a] }, { download_files: null });
    await select("a.txt");
    await press("d", { ctrlKey: true });
    expect(callsOf(calls, "download_files")[0].messageIds).toEqual([
      a.messageId,
    ]);
  });

  test("folders alone can't be downloaded", async () => {
    const calls = await openHub(
      { items: [folder("Trips")] },
      { download_files: null },
    );
    await select("Trips");
    await press("d", { ctrlKey: true });
    expect(callsOf(calls, "download_files")).toEqual([]);
    await act(async () => fireEvent.contextMenu(option("Trips")));
    await settle();
    expect(
      await screen.findByRole("menuitem", { name: "Rename" }),
    ).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Download" })).toBeNull();
  });

  test("a download that can't start names the file", async () => {
    await openHub(
      { items: [item("a.txt")] },
      { download_files: () => Promise.reject("No window") },
    );
    await menu("a.txt", "Download");
    expect(await screen.findByText('Couldn\'t download "a.txt"')).toBeTruthy();
    expect(screen.getByText("No window")).toBeTruthy();
  });

  test("several downloads that can't start are counted", async () => {
    await openHub(
      { items: [item("a.txt"), item("b.txt")] },
      { download_files: () => Promise.reject("No window") },
    );
    await select("a.txt", "b.txt");
    await press("d", { ctrlKey: true });
    expect(await screen.findByText("Couldn't download 2 files")).toBeTruthy();
  });

  test("a download that fails says why", async () => {
    const calls = await openHub(
      { items: [item("a.txt")] },
      { download_files: null },
    );
    await menu("a.txt", "Download");
    const [{ onEvent }] = callsOf(calls, "download_files");
    await send(onEvent, transfer({ status: "queued" }));
    await send(
      onEvent,
      transfer({ status: "failed", error: "FILE_REFERENCE_EXPIRED" }),
    );
    expect(await screen.findByText('Couldn\'t download "a.txt"')).toBeTruthy();
    expect(screen.getByText("FILE_REFERENCE_EXPIRED")).toBeTruthy();
  });
});

describe("the transfers sheet", () => {
  // Starts a download of a.txt and returns its Channel.
  async function download(answers = {}) {
    const calls = await openHub(
      { items: [item("a.txt"), item("b.txt")] },
      { download_files: null, cancel_transfer: null, ...answers },
    );
    await menu("a.txt", "Download");
    return { calls, onEvent: callsOf(calls, "download_files")[0].onEvent };
  }

  test("a transfer is cancelled from the sheet at once", async () => {
    const { calls, onEvent } = await download();
    await send(onEvent, transfer({ status: "running", percent: 10 }));
    await send(onEvent, transfer({ status: "queued" }));
    await click(transfersButton("Downloading"));
    await click(within(sheet()).getByRole("button", { name: "Cancel a.txt" }));
    expect(callsOf(calls, "cancel_transfer")).toEqual([{ id: "t1" }]);
    expect(within(sheet()).getByText("Cancelled")).toBeTruthy();
  });

  test("finished transfers leave the sidebar after a while", async () => {
    const { onEvent } = await download();
    await send(onEvent, transfer({ status: "queued" }));
    jest.useFakeTimers();
    await act(async () => sendToChannel(onEvent, transfer({ status: "done" })));
    expect(transfersButton("Transfers")).toBeTruthy();
    act(() => jest.advanceTimersByTime(7999));
    expect(transfersButton("Transfers")).toBeTruthy();
    act(() => jest.advanceTimersByTime(1));
    expect(transfersButton("Transfers")).toBeNull();
  });

  test("a failed transfer stays until the sheet has shown it", async () => {
    const { onEvent } = await download();
    await send(onEvent, transfer({ status: "queued" }));
    await send(onEvent, transfer({ status: "failed", error: "Disk full" }));
    jest.useFakeTimers();
    act(() => jest.advanceTimersByTime(10_000));
    expect(transfersButton("Transfers")).toBeTruthy();
    jest.useRealTimers();

    await click(transfersButton("Transfers"));
    expect(within(sheet()).getByText("Disk full")).toBeTruthy();
    jest.useFakeTimers();
    await act(async () =>
      fireEvent.click(within(sheet()).getByRole("button", { name: "Close" })),
    );
    act(() => jest.advanceTimersByTime(8000));
    expect(transfersButton("Transfers")).toBeNull();
  });

  test("Clear takes the finished transfers away", async () => {
    const { onEvent } = await download();
    await send(onEvent, transfer({ status: "queued" }));
    await send(onEvent, transfer({ status: "done" }));
    await click(transfersButton("Transfers"));
    await click(within(sheet()).getByRole("button", { name: "Clear" }));
    expect(transfersButton("Transfers")).toBeNull();
  });

  test("nothing can be cleared while a transfer runs", async () => {
    const { onEvent } = await download();
    await send(onEvent, transfer({ status: "queued" }));
    await click(transfersButton("Downloading"));
    expect(
      within(sheet()).getByText("You can keep using Dacin in the meantime."),
    ).toBeTruthy();
    expect(within(sheet()).queryByRole("button", { name: "Clear" })).toBeNull();
  });

  test("a new transfer clears the finished ones", async () => {
    const { calls, onEvent } = await download();
    await send(onEvent, transfer({ status: "queued" }));
    await send(onEvent, transfer({ status: "done" }));
    await menu("b.txt", "Download");
    const next = callsOf(calls, "download_files")[1].onEvent;
    await send(next, transfer({ id: "t2", name: "b.txt", status: "queued" }));
    await click(transfersButton("Downloading"));
    expect(within(sheet()).getByText("b.txt")).toBeTruthy();
    expect(within(sheet()).queryByText("a.txt")).toBeNull();
  });

  test("a finished upload shows the file's own thumbnail", async () => {
    mockConvertFileSrc("linux");
    const calls = await openHub(
      {},
      {
        upload_files: null,
        get_upload_source: null,
        get_thumbnail: "/cache/thumbnails/7.webp",
      },
    );
    await click(screen.getByRole("button", { name: "Upload File" }));
    const [{ onEvent }] = callsOf(calls, "upload_files");
    const photo = item("cat.png", { documentMessageId: 7 });
    await send(onEvent, transfer({ name: "cat.png", status: "queued" }));
    await send(
      onEvent,
      transfer({ name: "cat.png", status: "done", item: photo }),
    );
    await settle(10);
    expect(callsOf(calls, "get_thumbnail")).toContainEqual({
      channelId: 1,
      documentId: 7,
    });
    const thumbnail = sheet().querySelector("img");
    expect(thumbnail.getAttribute("src")).toBe(
      `asset://localhost/${encodeURIComponent("/cache/thumbnails/7.webp")}`,
    );
  });
});

describe("opening files", () => {
  test("double-clicking a file opens it in its app", async () => {
    const a = item("a.txt");
    const calls = await openHub({ items: [a] }, { open_file: null });
    await openItem("a.txt");
    expect(callsOf(calls, "open_file")).toEqual([
      expect.objectContaining({ ...channel, messageId: a.messageId }),
    ]);
    // Saved on this device: nothing to wait for.
    expect(hasLoader("a.txt")).toBe(false);
  });

  test("Enter opens the selected file", async () => {
    const calls = await openHub(
      { items: [item("a.txt")] },
      { open_file: null },
    );
    await select("a.txt");
    await press("Enter");
    expect(callsOf(calls, "open_file")).toHaveLength(1);
  });

  test("a file downloaded to open it shows a loader instead of a transfer", async () => {
    const calls = await openHub(
      { items: [item("a.txt")] },
      { open_file: null },
    );
    await openItem("a.txt");
    const [{ onEvent }] = callsOf(calls, "open_file");
    await send(onEvent, transfer({ id: "o1", status: "queued" }));
    expect(hasLoader("a.txt")).toBe(true);
    expect(transfersButton("Downloading")).toBeNull();

    await send(onEvent, transfer({ id: "o1", status: "done" }));
    expect(hasLoader("a.txt")).toBe(false);
  });

  test("Cancel opening stops the download, and the loader goes when it stopped", async () => {
    const calls = await openHub(
      { items: [item("a.txt")] },
      { open_file: null, cancel_transfer: null },
    );
    await openItem("a.txt");
    const [{ onEvent }] = callsOf(calls, "open_file");
    await send(onEvent, transfer({ id: "o1", status: "running", percent: 3 }));
    await menu("a.txt", "Cancel opening");
    expect(callsOf(calls, "cancel_transfer")).toEqual([{ id: "o1" }]);
    expect(hasLoader("a.txt")).toBe(true);

    await send(onEvent, transfer({ id: "o1", status: "cancelled" }));
    expect(hasLoader("a.txt")).toBe(false);
    await act(async () => fireEvent.contextMenu(option("a.txt")));
    await settle();
    expect(await screen.findByRole("menuitem", { name: "Open" })).toBeTruthy();
  });

  test("a file on its way isn't opened twice", async () => {
    const calls = await openHub(
      { items: [item("a.txt")] },
      { open_file: null },
    );
    await openItem("a.txt");
    await send(
      callsOf(calls, "open_file")[0].onEvent,
      transfer({ status: "queued" }),
    );
    await openItem("a.txt");
    expect(callsOf(calls, "open_file")).toHaveLength(1);
  });

  test("a file being downloaded isn't opened as well", async () => {
    const calls = await openHub(
      { items: [item("a.txt")] },
      { download_files: null, open_file: null },
    );
    await menu("a.txt", "Download");
    await send(
      callsOf(calls, "download_files")[0].onEvent,
      transfer({ status: "queued" }),
    );
    await openItem("a.txt");
    expect(callsOf(calls, "open_file")).toEqual([]);
  });

  test("a file that can't be opened says why", async () => {
    const calls = await openHub(
      { items: [item("a.txt")] },
      { open_file: null },
    );
    await openItem("a.txt");
    const [{ onEvent }] = callsOf(calls, "open_file");
    await send(onEvent, transfer({ id: "o1", status: "queued" }));
    await send(
      onEvent,
      transfer({ id: "o1", status: "failed", error: "Offline" }),
    );
    expect(await screen.findByText('Couldn\'t open "a.txt"')).toBeTruthy();
    expect(screen.getByText("Offline")).toBeTruthy();
    expect(hasLoader("a.txt")).toBe(false);
  });

  test("a file with no app to open it says so", async () => {
    await openHub(
      { items: [item("a.txt")] },
      { open_file: () => Promise.reject("No app could open this file") },
    );
    await openItem("a.txt");
    expect(await screen.findByText('Couldn\'t open "a.txt"')).toBeTruthy();
    expect(screen.getByText("No app could open this file")).toBeTruthy();
  });
});

describe("offline", () => {
  test("going offline keeps the hub open with its items and transfers", async () => {
    const calls = await openHub(
      { items: [item("a.txt")] },
      { download_files: null },
    );
    await menu("a.txt", "Download");
    await send(
      callsOf(calls, "download_files")[0].onEvent,
      transfer({ status: "queued" }),
    );
    await act(async () => window.dispatchEvent(new Event("offline")));
    await settle();
    expect(router.visited).toEqual([]);
    expect(shown()).toEqual(["a.txt"]);
    expect(transfersButton("Downloading")).toBeTruthy();
  });

  test("back online, the channel is listed again where the user was", async () => {
    let listing = {
      items: [folder("Trips"), item("plan.txt", { parentId: "Trips" })],
      unreadable: 0,
    };
    const calls = await openHub({}, { list_files: () => listing });
    await openItem("Trips");
    listing = {
      items: [...listing.items, item("tickets.txt", { parentId: "Trips" })],
      unreadable: 0,
    };
    await act(async () => window.dispatchEvent(new Event("online")));
    await settle(10);
    expect(callsOf(calls, "list_files")).toHaveLength(2);
    expect(shown()).toEqual(["tickets.txt", "plan.txt"]);
  });

  test("items saved on this device show while Telegram can't be reached", async () => {
    silenceErrors();
    await openHub(
      { cached: [item("a.txt")] },
      { setup_storage: () => Promise.reject("Connection lost") },
    );
    expect(shown()).toEqual(["a.txt"]);
    expect(
      await screen.findByText("Couldn't refresh channel items"),
    ).toBeTruthy();
  });
});
