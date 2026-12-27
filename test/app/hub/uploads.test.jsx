import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  within,
} from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { sendToChannel } from "../../helpers/tauri";
import { click, settle } from "../../helpers/react";
import {
  callsOf,
  folder,
  item,
  openHub,
  option,
  photos,
  shown,
  stubCanvas,
  transfersSheet,
  work,
} from "../../helpers/hub-page";

let restoreCanvas;
beforeEach(() => (restoreCanvas = stubCanvas()));
afterEach(() => restoreCanvas());

const channel = { channelId: 1, accessHash: 11, encrypted: true };
const upload = (fields) => ({ id: "t1", name: "a.txt", size: 2048, ...fields });

async function send(channelArg, message) {
  await act(async () => sendToChannel(channelArg, message));
  await settle();
}

async function openFolder(id) {
  await act(async () => fireEvent.doubleClick(option(id)));
  await settle();
}

const sheet = transfersSheet;

describe("uploading through the picker", () => {
  test("the picked files go into the open folder", async () => {
    const calls = await openHub(
      { items: [folder("Trips")] },
      { upload_files: null },
    );
    await openFolder("Trips");
    await click(screen.getByRole("button", { name: "Upload File" }));
    const [args] = callsOf(calls, "upload_files");
    expect(args).toMatchObject({ ...channel, parentId: "Trips" });
    expect(typeof args.onEvent.id).toBe("number");
  });

  test("an upload shows its progress in the sheet, which opens by itself", async () => {
    const calls = await openHub({}, { upload_files: null });
    await click(screen.getByRole("button", { name: "Upload File" }));
    const [{ onEvent }] = callsOf(calls, "upload_files");

    await send(onEvent, upload({ status: "queued" }));
    expect(within(sheet()).getByText("Uploading")).toBeTruthy();
    expect(within(sheet()).getByText("a.txt")).toBeTruthy();
    expect(within(sheet()).getByText("Waiting · 2 KB")).toBeTruthy();

    await send(onEvent, upload({ status: "running", percent: 50 }));
    expect(within(sheet()).getByText("1 KB / 2 KB")).toBeTruthy();
    expect(within(sheet()).getByText("50%")).toBeTruthy();

    const uploaded = item("a.txt", { size: 2048 });
    await send(onEvent, upload({ status: "done", item: uploaded }));
    expect(within(sheet()).getByText("Uploaded")).toBeTruthy();
    expect(within(sheet()).getByText("Nothing in progress.")).toBeTruthy();
    expect(shown()).toEqual(["a.txt"]);
  });

  test("an upload that fails says why", async () => {
    const calls = await openHub({}, { upload_files: null });
    await click(screen.getByRole("button", { name: "Upload File" }));
    const [{ onEvent }] = callsOf(calls, "upload_files");
    await send(onEvent, upload({ status: "queued" }));
    await send(
      onEvent,
      upload({ status: "failed", error: "FILE_PARTS_INVALID" }),
    );
    expect(await screen.findByText('Couldn\'t upload "a.txt"')).toBeTruthy();
    expect(screen.getAllByText("FILE_PARTS_INVALID").length).toBeGreaterThan(0);
  });

  test("a picker that can't open says so", async () => {
    await openHub({}, { upload_files: () => Promise.reject("No window") });
    await click(screen.getByRole("button", { name: "Upload File" }));
    expect(await screen.findByText("Couldn't upload files")).toBeTruthy();
    expect(screen.getByText("No window")).toBeTruthy();
  });

  test("a file uploaded after switching channels stays out of the new one", async () => {
    const calls = await openHub(
      { channels: [photos, work] },
      { upload_files: null },
    );
    await click(screen.getByRole("button", { name: "Upload File" }));
    const [{ onEvent }] = callsOf(calls, "upload_files");
    await send(onEvent, upload({ status: "queued" }));
    await click(screen.getByRole("button", { name: "Close" }));
    await click(await screen.findByRole("button", { name: "Work" }));
    await settle(10);
    await send(onEvent, upload({ status: "done", item: item("a.txt") }));
    expect(shown()).toEqual([]);
  });
});

describe("uploading files dropped from the computer", () => {
  let under;
  let pointAt;
  beforeEach(() => {
    under = null;
    pointAt = spyOn(document, "elementFromPoint").mockImplementation(
      () => under,
    );
  });
  afterEach(() => pointAt.mockRestore());

  // Tauri reports drags from the computer with their position in the window.
  async function dragFiles(type, position = { x: 10, y: 20 }) {
    await act(async () =>
      emit(`tauri://drag-${type}`, { paths: ["/home/me/a.txt"], position }),
    );
    await settle();
  }
  const outline = () => screen.queryByText("Drop to upload to");

  test("files dragged over a folder light it up and are named", async () => {
    await openHub({ items: [folder("Trips"), item("notes.txt")] });
    under = option("Trips").querySelector("img");
    await dragFiles("enter");
    expect(pointAt).toHaveBeenLastCalledWith(10, 20);
    expect(outline().textContent).toContain("Trips");
    expect(option("Trips").dataset.dropTarget).toBe("true");

    under = option("notes.txt");
    await dragFiles("over", { x: 40, y: 50 });
    expect(pointAt).toHaveBeenLastCalledWith(40, 50);
    expect(outline().textContent).toContain("Photos");
    expect(option("Trips").dataset.dropTarget).toBeUndefined();
  });

  test("files dragged away take the outline with them", async () => {
    await openHub({ items: [item("notes.txt")] });
    under = option("notes.txt");
    await dragFiles("enter");
    expect(outline()).toBeTruthy();
    await dragFiles("leave");
    expect(outline()).toBeNull();
  });

  test("files dropped on a folder are uploaded into it", async () => {
    const calls = await openHub(
      { items: [folder("Trips"), item("notes.txt")] },
      { upload_dropped: 0 },
    );
    under = option("Trips");
    await dragFiles("enter");
    await dragFiles("drop");
    expect(callsOf(calls, "upload_dropped")).toEqual([
      expect.objectContaining({ ...channel, parentId: "Trips" }),
    ]);
    expect(outline()).toBeNull();
    // Only when the hub opened, for files dropped before.
    expect(callsOf(calls, "forget_dropped")).toHaveLength(1);
  });

  test("files dropped on an empty folder are uploaded into it", async () => {
    const calls = await openHub(
      { items: [folder("Trips")] },
      { upload_dropped: 0 },
    );
    await openFolder("Trips");
    under = screen.getByText("Folder is Empty");
    await dragFiles("drop");
    expect(callsOf(calls, "upload_dropped")[0].parentId).toBe("Trips");
  });

  test("dropped files are shown in the sheet as they upload", async () => {
    const calls = await openHub(
      { items: [item("notes.txt")] },
      { upload_dropped: 0 },
    );
    under = option("notes.txt");
    await dragFiles("drop");
    const [{ onEvent }] = callsOf(calls, "upload_dropped");
    await send(onEvent, upload({ status: "queued" }));
    expect(within(sheet()).getByText("a.txt")).toBeTruthy();
  });

  test("dropped folders are skipped, and that is said", async () => {
    await openHub({ items: [item("notes.txt")] }, { upload_dropped: 2 });
    under = option("notes.txt");
    await dragFiles("drop");
    expect(await screen.findByText("2 folders skipped")).toBeTruthy();
    expect(screen.getByText("Only files can be uploaded.")).toBeTruthy();
  });

  test("one dropped folder is named in the singular", async () => {
    await openHub({ items: [item("notes.txt")] }, { upload_dropped: 1 });
    under = option("notes.txt");
    await dragFiles("drop");
    expect(await screen.findByText("1 folder skipped")).toBeTruthy();
  });

  test("a drop that can't be uploaded says so", async () => {
    await openHub(
      { items: [item("notes.txt")] },
      { upload_dropped: () => Promise.reject("Nothing was dropped") },
    );
    under = option("notes.txt");
    await dragFiles("drop");
    expect(await screen.findByText("Couldn't upload files")).toBeTruthy();
    expect(screen.getByText("Nothing was dropped")).toBeTruthy();
  });

  test("files dropped outside the items are forgotten, not uploaded", async () => {
    const calls = await openHub({ items: [item("notes.txt")] });
    under = screen.getByText("Channels");
    await dragFiles("enter");
    expect(outline()).toBeNull();
    await dragFiles("drop");
    expect(callsOf(calls, "upload_dropped")).toEqual([]);
    expect(callsOf(calls, "forget_dropped")).toHaveLength(2);
  });

  test("files dropped while no channel is open are forgotten", async () => {
    const calls = await openHub({ channels: [] });
    under = screen.getByText("No Channel Selected");
    await dragFiles("enter");
    expect(outline()).toBeNull();
    await dragFiles("drop");
    expect(callsOf(calls, "upload_dropped")).toEqual([]);
    expect(callsOf(calls, "forget_dropped")).toHaveLength(2);
  });

  test("files dropped while the channel loads are forgotten", async () => {
    const calls = await openHub(
      {},
      { list_files: () => new Promise(() => {}) },
    );
    // Where the items will be, under the bar.
    under = document.querySelector("header").nextElementSibling;
    await dragFiles("drop");
    expect(callsOf(calls, "upload_dropped")).toEqual([]);
    expect(callsOf(calls, "forget_dropped")).toHaveLength(2);
  });

  test("a forgetting that fails is only logged", async () => {
    const logged = spyOn(console, "error").mockImplementation(() => {});
    try {
      await openHub({}, { forget_dropped: () => Promise.reject("no state") });
      expect(logged).toHaveBeenCalledWith(
        "[drop] Can't forget dropped files:",
        "no state",
      );
    } finally {
      logged.mockRestore();
    }
  });

  test("the hub stops listening for drops once it closes", async () => {
    const calls = await openHub({ items: [item("notes.txt")] });
    under = option("notes.txt");
    cleanup();
    await settle();
    await dragFiles("drop");
    expect(callsOf(calls, "upload_dropped")).toEqual([]);
    expect(callsOf(calls, "forget_dropped")).toHaveLength(1);
  });
});
