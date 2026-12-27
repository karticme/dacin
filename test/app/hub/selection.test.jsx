import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { act, fireEvent, screen } from "@testing-library/react";
import { settle, type } from "../../helpers/react";
import {
  folder,
  item,
  openHub,
  option,
  shown,
  stubCanvas,
} from "../../helpers/hub-page";

let restoreCanvas;
beforeEach(() => (restoreCanvas = stubCanvas()));
afterEach(() => restoreCanvas());

// Shown newest first: Trips, d.txt, c.txt, b.txt, a.txt.
const items = () => [
  item("a.txt"),
  item("b.txt"),
  item("c.txt"),
  item("d.txt"),
  folder("Trips"),
  item("inside.txt", { parentId: "Trips" }),
];

const selected = () =>
  shown().filter((id) => option(id).getAttribute("aria-selected") === "true");

async function clickItem(id, keys = {}) {
  await act(async () => fireEvent.click(option(id), keys));
  await settle();
}

async function press(key, keys = {}) {
  let unhandled;
  await act(async () => {
    unhandled = fireEvent.keyDown(document.activeElement ?? document.body, {
      key,
      ...keys,
    });
  });
  await settle();
  return unhandled;
}

test("nothing is selected when a channel opens", async () => {
  await openHub({ items: items() });
  expect(shown()).toEqual(["Trips", "d.txt", "c.txt", "b.txt", "a.txt"]);
  expect(selected()).toEqual([]);
});

test("a click selects only the item clicked", async () => {
  await openHub({ items: items() });
  await clickItem("c.txt");
  expect(selected()).toEqual(["c.txt"]);
  await clickItem("a.txt");
  expect(selected()).toEqual(["a.txt"]);
});

test("Ctrl-click adds an item to the selection or takes it away", async () => {
  await openHub({ items: items() });
  await clickItem("d.txt");
  await clickItem("b.txt", { ctrlKey: true });
  expect(selected()).toEqual(["d.txt", "b.txt"]);
  await clickItem("d.txt", { ctrlKey: true });
  expect(selected()).toEqual(["b.txt"]);
});

test("Shift-click selects everything from the item clicked before", async () => {
  await openHub({ items: items() });
  await clickItem("d.txt");
  await clickItem("a.txt", { shiftKey: true });
  expect(selected()).toEqual(["d.txt", "c.txt", "b.txt", "a.txt"]);
  // Shift starts from the same item again.
  await clickItem("Trips", { shiftKey: true });
  expect(selected()).toEqual(["Trips", "d.txt"]);
});

test("Escape clears the selection", async () => {
  await openHub({ items: items() });
  await clickItem("d.txt");
  await clickItem("c.txt", { ctrlKey: true });
  expect(await press("Escape")).toBe(false);
  expect(selected()).toEqual([]);
});

test("Escape without a selection is left to the page", async () => {
  await openHub({ items: items() });
  expect(await press("Escape")).toBe(true);
});

test("a click on the space between items clears the selection", async () => {
  await openHub({ items: items() });
  await clickItem("d.txt");
  await act(async () => fireEvent.click(screen.getByRole("listbox")));
  await settle();
  expect(selected()).toEqual([]);
});

test("the arrow keys select the next or previous item", async () => {
  await openHub({ items: items() });
  // Without a selection the first item is chosen.
  await press("ArrowRight");
  expect(selected()).toEqual(["Trips"]);
  await press("ArrowRight");
  expect(selected()).toEqual(["d.txt"]);
  expect(document.activeElement).toBe(option("d.txt"));
  await press("ArrowLeft");
  expect(selected()).toEqual(["Trips"]);
});

test("Enter opens the selected folder", async () => {
  await openHub({ items: items() });
  await clickItem("Trips");
  await press("Enter");
  expect(shown()).toEqual(["inside.txt"]);
});

test("Enter does nothing while several items are selected", async () => {
  await openHub({ items: items() });
  await clickItem("Trips");
  await clickItem("d.txt", { ctrlKey: true });
  expect(await press("Enter")).toBe(true);
  expect(shown()).toContain("d.txt");
});

test("items hidden by a search aren't acted on", async () => {
  await openHub({ items: items() });
  await clickItem("a.txt");
  await type(screen.getByPlaceholderText("Search items"), "b");
  await settle();
  expect(shown()).toEqual(["b.txt"]);
  await press("Backspace", { ctrlKey: true });
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("right-clicking a selected item keeps the whole selection", async () => {
  await openHub({ items: items() });
  await clickItem("d.txt");
  await clickItem("c.txt", { ctrlKey: true });
  await act(async () => fireEvent.contextMenu(option("c.txt")));
  await settle();
  expect(selected()).toEqual(["d.txt", "c.txt"]);
  expect(
    await screen.findByRole("menuitem", { name: "Delete 2 items" }),
  ).toBeTruthy();
});

test("right-clicking another item selects it alone", async () => {
  await openHub({ items: items() });
  await clickItem("d.txt");
  await act(async () => fireEvent.contextMenu(option("a.txt")));
  await settle();
  expect(selected()).toEqual(["a.txt"]);
  expect(await screen.findByRole("menuitem", { name: "Rename" })).toBeTruthy();
});

test("a rectangle dragged from the space between items selects those it covers", async () => {
  await openHub({ items: items() });
  // happy-dom lays nothing out: here the items are one column of 100 px rows.
  const order = shown();
  const area = screen.getByRole("listbox").closest("main");
  const size = (name) =>
    Object.defineProperty(area, name, { value: 1000, configurable: true });
  const sizes = ["clientWidth", "clientHeight", "scrollWidth", "scrollHeight"];
  sizes.forEach(size);
  const layout = spyOn(
    Element.prototype,
    "getBoundingClientRect",
  ).mockImplementation(function () {
    const row = order.indexOf(this.dataset?.itemId);
    return row < 0
      ? {
          left: 0,
          top: 0,
          right: 1000,
          bottom: 1000,
          width: 1000,
          height: 1000,
        }
      : {
          left: 0,
          top: row * 100,
          right: 100,
          bottom: row * 100 + 100,
          width: 100,
          height: 100,
        };
  });
  try {
    const blank = screen.getByRole("listbox");
    await act(async () =>
      fireEvent.pointerDown(blank, { button: 0, clientX: 50, clientY: 150 }),
    );
    await act(async () =>
      fireEvent.pointerMove(blank, { buttons: 1, clientX: 60, clientY: 350 }),
    );
    await act(async () => fireEvent.pointerUp(blank, { button: 0 }));
    await settle();
    expect(selected()).toEqual(["d.txt", "c.txt", "b.txt"]);
  } finally {
    layout.mockRestore();
    for (const name of sizes) delete area[name];
  }
});
