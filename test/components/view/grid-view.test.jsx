import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import GridView from "@/components/view/grid-view";
import { stubTextCanvas } from "../../helpers/canvas";
import { menuItems, openContextMenu } from "../../helpers/components-menu";

const trips = { id: "d1", name: "Trips", type: "folder", size: 0 };
const report = { id: "f1", name: "report.pdf", size: 2048 };
const empty = { id: "f2", name: "empty.txt", size: 0 };
const none = { ids: new Set(), tabStop: "d1", group: { count: 0, files: 0 } };

// Names are fitted on two lines with a canvas, which happy-dom doesn't have, in a box that has no
// width in happy-dom: here it is wide enough for every name.
let restoreCanvas;
beforeEach(() => {
  restoreCanvas = stubTextCanvas((text) => ({ width: text.length * 7 }));
  Object.defineProperty(HTMLParagraphElement.prototype, "clientWidth", {
    configurable: true,
    get: () => 10_000,
  });
});
afterEach(() => {
  restoreCanvas();
  delete HTMLParagraphElement.prototype.clientWidth;
});

function renderGrid(props = {}) {
  const calls = [];
  const record =
    (name) =>
    (...args) =>
      calls.push([name, ...args]);
  render(
    <GridView
      data={[trips, report, empty]}
      selection={none}
      opening={new Map()}
      onSelect={record("select")}
      onOpen={record("open")}
      onCancelOpen={record("cancelOpen")}
      onRename={record("rename")}
      onDelete={record("delete")}
      onDownload={record("download")}
      {...props}
    />,
  );
  return calls;
}

const option = (name) => screen.getByRole("option", { name: new RegExp(name) });

test("every item is an option of the list, in order, with its icon and name", () => {
  renderGrid();
  const list = screen.getByRole("listbox", { name: "Files and folders" });
  const options = [...list.querySelectorAll('[role="option"]')];
  expect(options.map((item) => item.dataset.itemId)).toEqual([
    "d1",
    "f1",
    "f2",
  ]);
  expect(screen.getByAltText("Trips").getAttribute("src")).toBe(
    "/item-thumbnails/folder.webp",
  );
  expect(option("report.pdf").textContent).toStartWith("report.pdf");
});

test("an empty folder is an empty list", () => {
  render(<GridView selection={none} opening={new Map()} />);
  expect(screen.getByRole("listbox").children).toHaveLength(0);
});

test("files and folders show their size, an empty file none", () => {
  renderGrid();
  expect(option("Trips").textContent).toContain("0 KB");
  expect(option("report.pdf").textContent).toContain("2 KB");
  expect(option("empty.txt").textContent).toBe("empty.txt");
});

test("the selection, the item Tab leads to and the drop target are marked", () => {
  renderGrid({
    selection: {
      ids: new Set(["f1", "f2"]),
      tabStop: "f1",
      group: { count: 2, files: 2 },
    },
    dropTargetId: "d1",
  });
  expect(option("report.pdf").getAttribute("aria-selected")).toBe("true");
  expect(option("empty.txt").getAttribute("aria-selected")).toBe("true");
  expect(option("Trips").getAttribute("aria-selected")).toBe("false");
  expect(option("report.pdf").tabIndex).toBe(0);
  expect(option("Trips").tabIndex).toBe(-1);
  expect(option("Trips").dataset.dropTarget).toBe("true");
  expect(option("report.pdf").dataset.dropTarget).toBeUndefined();
});

test("a file being opened shows a loader over its icon", () => {
  renderGrid({ opening: new Map([["f1", "t1"]]) });
  // The loader is the only animated drawing.
  expect(option("report.pdf").querySelector("svg animate")).not.toBeNull();
  expect(option("Trips").querySelector("svg animate")).toBeNull();
});

test("the menu of a selected item acts on the whole selection, others on themselves", async () => {
  renderGrid({
    selection: {
      ids: new Set(["f1", "f2"]),
      tabStop: "f1",
      group: { count: 2, files: 2 },
    },
  });
  expect(menuItems(await openContextMenu(option("report.pdf")))).toEqual([
    "Download 2 files",
    "Delete 2 items",
  ]);
  await act(async () =>
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" }),
  );
  expect(menuItems(await openContextMenu(option("Trips")))).toEqual([
    "Open",
    "Rename",
    "Delete",
  ]);
});

test("double-clicking an item opens it", async () => {
  const calls = renderGrid();
  await act(async () => fireEvent.doubleClick(option("Trips")));
  expect(calls).toEqual([["open", trips]]);
});
