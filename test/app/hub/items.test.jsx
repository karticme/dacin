import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { click, settle, type } from "../../helpers/react";
import {
  callsOf,
  folder,
  item,
  openHub,
  option,
  photos,
  shown,
  stubCanvas,
  work,
} from "../../helpers/hub-page";

let restoreCanvas;
beforeEach(() => (restoreCanvas = stubCanvas()));
afterEach(() => restoreCanvas());

const channel = { channelId: 1, accessHash: 11, encrypted: true };

async function menu(id, action) {
  await act(async () => fireEvent.contextMenu(option(id)));
  await settle();
  await click(await screen.findByRole("menuitem", { name: action }));
}

async function press(key, keys = {}) {
  await act(async () => fireEvent.keyDown(document.body, { key, ...keys }));
  await settle();
}

async function createFolder(name) {
  await click(screen.getByRole("button", { name: "Add Folder" }));
  await type(screen.getByPlaceholderText("Personal"), name);
  await click(screen.getByRole("button", { name: "Create" }));
  await settle();
}

const dialog = () => screen.getByRole("dialog");

describe("creating folders", () => {
  test("a folder is made at the top level and shown", async () => {
    const calls = await openHub(
      {},
      {
        create_folder: (args) => folder(args.name, { parentId: args.parentId }),
      },
    );
    await createFolder("Docs");
    expect(callsOf(calls, "create_folder")).toEqual([
      { ...channel, name: "Docs", parentId: "" },
    ]);
    expect(shown()).toEqual(["Docs"]);
    expect(await screen.findByText("Folder created")).toBeTruthy();
    expect(
      screen.getByText('Folder "Docs" created successfully.'),
    ).toBeTruthy();
  });

  test("a folder made in an open folder goes inside it", async () => {
    const calls = await openHub(
      { items: [folder("Trips")] },
      {
        create_folder: (args) => folder(args.name, { parentId: args.parentId }),
      },
    );
    await act(async () => fireEvent.doubleClick(option("Trips")));
    await settle();
    await createFolder("Rome");
    expect(callsOf(calls, "create_folder")[0].parentId).toBe("Trips");
    expect(shown()).toEqual(["Rome"]);
  });

  test("a folder made after switching channels stays out of the new one", async () => {
    const made = Promise.withResolvers();
    await openHub(
      { channels: [photos, work] },
      { create_folder: () => made.promise },
    );
    await createFolder("Docs");
    await click(await screen.findByRole("button", { name: "Work" }));
    await settle(10);
    await act(async () => made.resolve(folder("Docs")));
    await settle();
    expect(shown()).toEqual([]);
  });
});

describe("renaming", () => {
  test("a file keeps its extension when renamed", async () => {
    const notes = item("notes.txt");
    const calls = await openHub(
      { items: [notes] },
      { rename_item: ({ newName }) => ({ ...notes, name: newName }) },
    );
    await menu("notes.txt", "Rename");
    expect(within(dialog()).getByText("Rename File")).toBeTruthy();
    expect(within(dialog()).getByText(".txt")).toBeTruthy();
    const input = within(dialog()).getByRole("textbox");
    expect(input.value).toBe("notes");

    await type(input, "todo");
    await click(within(dialog()).getByRole("button", { name: "Rename" }));
    await settle();
    expect(callsOf(calls, "rename_item")).toEqual([
      { ...channel, messageId: notes.messageId, newName: "todo.txt" },
    ]);
    expect(option("notes.txt").textContent).toContain("todo.txt");
    expect(await screen.findByText("Item renamed")).toBeTruthy();
    expect(screen.getByText('"notes.txt" renamed to "todo.txt".')).toBeTruthy();
  });

  test("Ctrl+R renames the selected folder", async () => {
    const trips = folder("Trips");
    const calls = await openHub(
      { items: [trips] },
      { rename_item: ({ newName }) => ({ ...trips, name: newName }) },
    );
    await click(option("Trips"));
    await press("r", { ctrlKey: true });
    expect(within(dialog()).getByText("Rename Folder")).toBeTruthy();
    await type(within(dialog()).getByRole("textbox"), "Holidays");
    await click(within(dialog()).getByRole("button", { name: "Rename" }));
    await settle();
    expect(callsOf(calls, "rename_item")[0].newName).toBe("Holidays");
    expect(option("Trips").textContent).toContain("Holidays");
  });
});

describe("deleting", () => {
  test("a file is deleted after asking", async () => {
    const notes = item("notes.txt");
    const calls = await openHub(
      { items: [notes, item("keep.txt")] },
      { delete_item: [] },
    );
    await menu("notes.txt", "Delete");
    expect(within(dialog()).getByText("Delete File")).toBeTruthy();
    expect(within(dialog()).getByText("notes.txt")).toBeTruthy();
    expect(within(dialog()).queryByText(/Everything inside/)).toBeNull();

    await click(within(dialog()).getByRole("button", { name: "Delete" }));
    await settle();
    expect(callsOf(calls, "delete_item")).toEqual([
      { ...channel, messageId: notes.messageId },
    ]);
    expect(shown()).toEqual(["keep.txt"]);
    expect(await screen.findByText('"notes.txt" deleted')).toBeTruthy();
  });

  test("cancelling deletes nothing", async () => {
    const calls = await openHub(
      { items: [item("notes.txt")] },
      { delete_item: [] },
    );
    await menu("notes.txt", "Delete");
    await click(within(dialog()).getByRole("button", { name: "Cancel" }));
    expect(callsOf(calls, "delete_item")).toEqual([]);
    expect(shown()).toEqual(["notes.txt"]);
  });

  test("deleting a folder warns about its contents and removes them too", async () => {
    await openHub(
      {
        items: [
          folder("Trips"),
          item("plan.txt", { parentId: "Trips" }),
          item("notes.txt"),
        ],
      },
      { delete_item: ["plan.txt"] },
    );
    await menu("Trips", "Delete");
    expect(within(dialog()).getByText("Delete Folder")).toBeTruthy();
    expect(
      within(dialog()).getByText(/Everything inside will be deleted too/),
    ).toBeTruthy();
    await click(within(dialog()).getByRole("button", { name: "Delete" }));
    await settle();
    expect(shown()).toEqual(["notes.txt"]);
    await type(screen.getByPlaceholderText("Search items"), "plan");
    await settle();
    expect(shown()).toEqual([]);
  });

  test("an empty folder is deleted without a warning about contents", async () => {
    await openHub({ items: [folder("Empty")] }, { delete_item: [] });
    await menu("Empty", "Delete");
    expect(within(dialog()).queryByText(/Everything inside/)).toBeNull();
  });

  test("Ctrl+Backspace deletes the selected items one after another", async () => {
    const a = item("a.txt");
    const b = item("b.txt");
    const calls = await openHub(
      { items: [a, b, item("c.txt")] },
      { delete_item: [] },
    );
    await click(option("a.txt"));
    await act(async () => fireEvent.click(option("b.txt"), { ctrlKey: true }));
    await press("Backspace", { ctrlKey: true });
    expect(within(dialog()).getByText("Delete 2 Items")).toBeTruthy();
    expect(within(dialog()).getByText("2 items")).toBeTruthy();

    await click(within(dialog()).getByRole("button", { name: "Delete" }));
    await settle();
    expect(callsOf(calls, "delete_item").map((c) => c.messageId)).toEqual([
      b.messageId,
      a.messageId,
    ]);
    expect(shown()).toEqual(["c.txt"]);
    expect(await screen.findByText("2 items deleted")).toBeTruthy();
  });
});

describe("a change Telegram refuses is shown once and changes nothing", () => {
  test("a folder that can't be created isn't shown", async () => {
    await openHub({}, { create_folder: () => Promise.reject("FLOOD_WAIT_X") });
    await createFolder("Docs");
    expect(await screen.findByText("Failed to create folder")).toBeTruthy();
    expect(screen.getByText("FLOOD_WAIT_X")).toBeTruthy();
    expect(shown()).toEqual([]);
  });

  test("an item that can't be renamed keeps its name", async () => {
    await openHub(
      { items: [item("notes.txt")] },
      { rename_item: () => Promise.reject("MESSAGE_ID_INVALID") },
    );
    await menu("notes.txt", "Rename");
    await type(within(dialog()).getByRole("textbox"), "todo");
    await click(within(dialog()).getByRole("button", { name: "Rename" }));
    expect(await screen.findByText("Failed to rename item")).toBeTruthy();
    expect(screen.getByText("MESSAGE_ID_INVALID")).toBeTruthy();
    expect(option("notes.txt").textContent).toContain("notes.txt");
  });

  test("an item that can't be deleted stays", async () => {
    await openHub(
      { items: [item("notes.txt")] },
      { delete_item: () => Promise.reject("CHANNEL_PRIVATE") },
    );
    await menu("notes.txt", "Delete");
    await click(within(dialog()).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Failed to delete item")).toBeTruthy();
    expect(screen.getByText("CHANNEL_PRIVATE")).toBeTruthy();
    expect(shown()).toEqual(["notes.txt"]);
  });

  test("deleting several stops at the first refusal and keeps what wasn't deleted", async () => {
    let answered = 0;
    await openHub(
      { items: [item("a.txt"), item("b.txt"), item("c.txt")] },
      {
        delete_item: () =>
          answered++ === 0 ? [] : Promise.reject("FLOOD_WAIT_X"),
      },
    );
    await click(option("a.txt"));
    await act(async () => fireEvent.click(option("b.txt"), { ctrlKey: true }));
    await press("Backspace", { ctrlKey: true });
    await click(within(dialog()).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Failed to delete all items")).toBeTruthy();
    // b.txt went first, as when nothing fails.
    expect(shown().sort()).toEqual(["a.txt", "c.txt"]);
  });
});

describe("moving by dragging", () => {
  // Thumbnails fly back when nothing is dropped, cancelling the flight in. Browsers mark the
  // cancelled flight's `finished` as handled (Web Animations spec), happy-dom doesn't.
  let animate;
  beforeEach(() => {
    animate = spyOn(Element.prototype, "animate").mockImplementation(() => ({
      finished: Promise.resolve(),
      cancel() {},
    }));
  });
  afterEach(() => animate.mockRestore());

  // Presses an item's icon, moves past the drag distance onto `over`, and lets go there.
  async function drag(id, over, { drop = true } = {}) {
    const handle = option(id).querySelector("[data-drag-handle]");
    await act(async () =>
      fireEvent.pointerDown(handle, { button: 0, clientX: 0, clientY: 0 }),
    );
    await act(async () =>
      fireEvent.pointerMove(over, { buttons: 1, clientX: 30, clientY: 30 }),
    );
    await settle();
    if (drop) {
      await act(async () => fireEvent.pointerUp(over, { button: 0 }));
      await settle();
    }
  }
  const moved = (calls) => callsOf(calls, "move_items");
  const intoFolder = ({ messageIds, parentId }) =>
    messageIds.map((messageId) => ({ messageId, parentId }));

  test("an item dropped on a folder moves into it", async () => {
    const notes = item("notes.txt");
    const calls = await openHub(
      { items: [folder("Trips"), notes] },
      {
        move_items: ({ parentId }) => [{ ...notes, parentId }],
      },
    );
    await drag("notes.txt", option("Trips"), { drop: false });
    expect(option("Trips").dataset.dropTarget).toBe("true");

    await act(async () => fireEvent.pointerUp(option("Trips"), { button: 0 }));
    await settle();
    expect(moved(calls)).toEqual([
      { ...channel, messageIds: [notes.messageId], parentId: "Trips" },
    ]);
    expect(shown()).toEqual(["Trips"]);
    expect(await screen.findByText('Moved to "Trips"')).toBeTruthy();
  });

  test("dragging a selected item moves the whole selection", async () => {
    const a = item("a.txt");
    const b = item("b.txt");
    const calls = await openHub(
      { items: [folder("Trips"), a, b] },
      {
        move_items: ({ messageIds, parentId }) =>
          [a, b]
            .filter((i) => messageIds.includes(i.messageId))
            .map((i) => ({ ...i, parentId })),
      },
    );
    await click(option("a.txt"));
    await act(async () => fireEvent.click(option("b.txt"), { ctrlKey: true }));
    await drag("a.txt", option("Trips"));
    expect(moved(calls).map(intoFolder)).toEqual([
      [
        { messageId: b.messageId, parentId: "Trips" },
        { messageId: a.messageId, parentId: "Trips" },
      ],
    ]);
    expect(await screen.findByText('Moved to "Trips"')).toBeTruthy();
    expect(shown()).toEqual(["Trips"]);
  });

  test("an item dropped on the top of the path moves out of its folder", async () => {
    const plan = item("plan.txt", { parentId: "Trips" });
    const calls = await openHub(
      { items: [folder("Trips"), plan] },
      { move_items: ({ parentId }) => [{ ...plan, parentId }] },
    );
    await act(async () => fireEvent.doubleClick(option("Trips")));
    await settle();
    const nav = screen.getByRole("navigation", { name: "breadcrumb" });
    await drag("plan.txt", within(nav).getByText("Photos"));
    expect(moved(calls)[0].parentId).toBe("");
    expect(await screen.findByText('Moved to "Photos"')).toBeTruthy();
    expect(shown()).toEqual([]);
  });

  test("a move Telegram refuses lists the folder again, as some items may have moved", async () => {
    const calls = await openHub(
      { items: [folder("Trips"), item("notes.txt")] },
      { move_items: () => Promise.reject("FLOOD_WAIT_X") },
    );
    const listed = callsOf(calls, "list_files").length;
    await drag("notes.txt", option("Trips"));
    expect(await screen.findByText("Couldn't move everything")).toBeTruthy();
    expect(screen.getByText("FLOOD_WAIT_X")).toBeTruthy();
    await settle();
    expect(callsOf(calls, "list_files")).toHaveLength(listed + 1);
  });

  test("a folder can't be dropped into itself", async () => {
    const calls = await openHub(
      { items: [folder("Trips"), item("notes.txt")] },
      { move_items: [] },
    );
    await drag("Trips", option("Trips"), { drop: false });
    expect(option("Trips").dataset.dropTarget).toBeUndefined();
    await act(async () => fireEvent.pointerUp(option("Trips"), { button: 0 }));
    await settle();
    expect(moved(calls)).toEqual([]);
  });

  test("Escape stops a drag without moving anything", async () => {
    const calls = await openHub(
      { items: [folder("Trips"), item("notes.txt")] },
      { move_items: [] },
    );
    await drag("notes.txt", option("Trips"), { drop: false });
    await press("Escape");
    expect(option("Trips").dataset.dropTarget).toBeUndefined();
    await act(async () => fireEvent.pointerUp(option("Trips"), { button: 0 }));
    await settle();
    expect(moved(calls)).toEqual([]);
    // Escape only ended the drag: the item dragged stays selected.
    expect(option("notes.txt").getAttribute("aria-selected")).toBe("true");
  });
});
