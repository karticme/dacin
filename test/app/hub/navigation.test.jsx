import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { click, pick, settle, type } from "../../helpers/react";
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

// Photos
// ├── Trips
// │   ├── Rome
// │   │   └── rome-plan.txt
// │   └── plan.txt
// ├── plan-b.txt
// └── notes.txt
const tree = () => [
  folder("Trips"),
  folder("Rome", { parentId: "Trips" }),
  item("rome-plan.txt", { parentId: "Rome" }),
  item("plan.txt", { parentId: "Trips" }),
  item("plan-b.txt"),
  item("notes.txt"),
];

async function open(id) {
  await act(async () => fireEvent.doubleClick(option(id)));
  await settle();
}

const path = () =>
  within(screen.getByRole("navigation", { name: "breadcrumb" }))
    .getAllByRole("listitem")
    .map((crumb) => crumb.textContent);
const heading = () => screen.getByRole("heading").textContent;
// The bar's first two buttons go back and forward.
const historyButtons = () =>
  within(document.querySelector("header")).getAllByRole("button");
const search = (text) =>
  type(screen.getByPlaceholderText("Search items"), text);
const scopes = () => screen.getByRole("group", { name: "Where to search" });

test("the channel opens at its top level, folders first", async () => {
  await openHub({ items: tree() });
  expect(shown()).toEqual(["Trips", "notes.txt", "plan-b.txt"]);
  expect(path()).toEqual(["Photos"]);
  expect(heading()).toBe("Photos");
});

test("double-clicking a folder opens it", async () => {
  await openHub({ items: tree() });
  await open("Trips");
  expect(shown()).toEqual(["Rome", "plan.txt"]);
  expect(heading()).toBe("Trips");
  await open("Rome");
  expect(shown()).toEqual(["rome-plan.txt"]);
  expect(path()).toEqual(["Photos", "Trips", "Rome"]);
});

test("a folder in the path opens it again", async () => {
  await openHub({ items: tree() });
  await open("Trips");
  await open("Rome");
  const nav = screen.getByRole("navigation", { name: "breadcrumb" });
  await click(within(nav).getByText("Photos"));
  expect(shown()).toEqual(["Trips", "notes.txt", "plan-b.txt"]);
  expect(path()).toEqual(["Photos"]);
});

test("back and forward go through the folders viewed", async () => {
  await openHub({ items: tree() });
  const [back, forward] = historyButtons();
  expect(back.disabled).toBe(true);
  expect(forward.disabled).toBe(true);

  await open("Trips");
  await open("Rome");
  await click(back);
  expect(heading()).toBe("Trips");
  await click(back);
  expect(heading()).toBe("Photos");
  expect(back.disabled).toBe(true);

  await click(forward);
  expect(heading()).toBe("Trips");
  await click(forward);
  expect(heading()).toBe("Rome");
  expect(forward.disabled).toBe(true);
});

test("opening a folder after going back drops the folders ahead", async () => {
  await openHub({ items: tree() });
  await open("Trips");
  await open("Rome");
  const [back, forward] = historyButtons();
  await click(back);
  await click(back);
  await open("Trips");
  expect(forward.disabled).toBe(true);
});

test("Ctrl+Up opens the parent folder and selects the one left", async () => {
  await openHub({ items: tree() });
  await open("Trips");
  await open("Rome");
  await act(async () =>
    fireEvent.keyDown(document.body, { key: "ArrowUp", ctrlKey: true }),
  );
  await settle();
  expect(heading()).toBe("Trips");
  expect(option("Rome").getAttribute("aria-selected")).toBe("true");
});

test("a folder that's gone from the channel shows its top level instead", async () => {
  let items = tree();
  await openHub({}, { list_files: () => ({ items, unreadable: 0 }) });
  await open("Trips");
  // Deleted on another device; the channel is listed again when the connection comes back.
  items = items.filter((i) => i.id !== "Trips" && i.parentId !== "Trips");
  await act(async () => window.dispatchEvent(new Event("online")));
  await settle(10);
  expect(heading()).toBe("Photos");
  expect(shown()).toEqual(["notes.txt", "plan-b.txt"]);
});

test("searching at the top level finds items anywhere in the channel", async () => {
  await openHub({ items: tree() });
  await search("PLAN");
  await settle();
  expect(shown().sort()).toEqual(["plan-b.txt", "plan.txt", "rome-plan.txt"]);
  // At the top level there is only the whole channel to search.
  expect(within(scopes()).queryAllByRole("button")).toEqual([]);
  expect(within(scopes()).getByText("Photos")).toBeTruthy();
  expect(screen.queryByRole("navigation", { name: "breadcrumb" })).toBeNull();
});

test("a search that finds nothing says so", async () => {
  await openHub({ items: tree() });
  await search("  zebra ");
  await settle();
  expect(shown()).toEqual([]);
  expect(screen.getByText("No Results Found")).toBeTruthy();
  expect(screen.getByText('No items matching "zebra".')).toBeTruthy();
});

test("inside a folder the search looks there first, or in the whole channel", async () => {
  await openHub({ items: tree() });
  await open("Trips");
  await search("plan");
  await settle();
  expect(shown().sort()).toEqual(["plan.txt", "rome-plan.txt"]);
  const trips = within(scopes()).getByRole("button", { name: "Trips" });
  expect(trips.getAttribute("aria-pressed")).toBe("true");

  await click(within(scopes()).getByRole("button", { name: "Photos" }));
  await settle();
  expect(shown().sort()).toEqual(["plan-b.txt", "plan.txt", "rome-plan.txt"]);
});

test("clearing the search shows the folder again", async () => {
  await openHub({ items: tree() });
  await search("plan");
  await settle();
  await search("");
  await settle();
  expect(shown()).toEqual(["Trips", "notes.txt", "plan-b.txt"]);
  expect(path()).toEqual(["Photos"]);
});

test("opening a folder from the results ends the search", async () => {
  await openHub({ items: tree() });
  await search("rome");
  await settle();
  await open("Rome");
  expect(screen.getByPlaceholderText("Search items").value).toBe("");
  expect(shown()).toEqual(["rome-plan.txt"]);
  expect(path()).toEqual(["Photos", "Trips", "Rome"]);
});

test("items can be sorted by name, size or type, folders always first", async () => {
  await openHub({
    items: [
      item("b.txt", { size: 10 }),
      item("a10.pdf", { size: 5000 }),
      item("a9.txt", { size: 300 }),
      folder("Zeta"),
    ],
  });
  // Newest first until another order is chosen.
  expect(shown()).toEqual(["Zeta", "a9.txt", "a10.pdf", "b.txt"]);

  const sort = screen.getByRole("combobox");
  await pick(sort, "Name");
  expect(shown()).toEqual(["Zeta", "a9.txt", "a10.pdf", "b.txt"]);
  await pick(sort, "Size");
  expect(shown()).toEqual(["Zeta", "a10.pdf", "a9.txt", "b.txt"]);
  await pick(sort, "Type");
  expect(shown()).toEqual(["Zeta", "a10.pdf", "a9.txt", "b.txt"]);
  await pick(sort, "Created");
  expect(shown()).toEqual(["Zeta", "a9.txt", "a10.pdf", "b.txt"]);
});

test("the items can be shown as a list with their size and type", async () => {
  await openHub({
    items: [item("notes.txt", { size: 2048 }), folder("Trips")],
  });
  const [grid, list] = screen.getAllByRole("tab");
  expect(grid.getAttribute("aria-selected")).toBe("true");

  await click(list);
  expect(list.getAttribute("aria-selected")).toBe("true");
  expect(screen.getByText("Date Created")).toBeTruthy();
  expect(option("notes.txt").textContent).toContain("2 KB");
  expect(option("notes.txt").textContent).toContain("TXT");
  expect(option("Trips").textContent).toContain("Folder");

  await click(grid);
  expect(screen.queryByText("Date Created")).toBeNull();
  expect(shown()).toEqual(["Trips", "notes.txt"]);
});

test("sorting and the views can't be changed while there is nothing to show", async () => {
  await openHub();
  expect(screen.getByRole("combobox").disabled).toBe(true);
  for (const tab of screen.getAllByRole("tab"))
    expect(tab.getAttribute("aria-disabled")).toBe("true");
});
