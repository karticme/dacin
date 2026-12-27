import { afterAll, beforeAll, expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import ListView from "@/components/view/list-view";
import { menuItems, openContextMenu } from "../../helpers/components-menu";

const trips = {
  id: "d1",
  name: "Trips",
  type: "folder",
  size: 0,
  createdAt: "2026-03-06T14:30:00Z",
};
const report = {
  id: "f1",
  name: "report.pdf",
  size: 2048,
  created_at: "2026-01-20T08:05:00Z",
};
const readme = { id: "f2", name: "README", size: 0 };
const none = { ids: new Set(), tabStop: "d1", group: { count: 0, files: 0 } };

// Dates are shown in the local time zone.
const timeZone = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Etc/UTC";
});
afterAll(() => {
  process.env.TZ = timeZone ?? "Etc/UTC";
});

function renderList(props = {}) {
  const calls = [];
  const record =
    (name) =>
    (...args) =>
      calls.push([name, ...args]);
  render(
    <ListView
      data={[trips, report, readme]}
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
const cells = (name) =>
  [...option(name).children].map((cell) => cell.textContent);

test("the list has a heading for each column, hidden from screen readers", () => {
  renderList();
  const list = screen.getByRole("listbox", { name: "Files and folders" });
  const heading = list.firstElementChild;
  expect(heading.getAttribute("aria-hidden")).toBe("true");
  expect([...heading.children].map((cell) => cell.textContent)).toEqual([
    "",
    "Name",
    "Size",
    "Type",
    "Date Created",
  ]);
});

test("each row shows the item's name, size, type and creation date", () => {
  renderList();
  const [, name, size, type, created] = cells("Trips");
  expect([name, size, type]).toEqual(["Trips", "0 KB", "Folder"]);
  expect(created).toMatch(/^06 Mar 2026(,| at) 14:30$/);
  expect(cells("report.pdf").slice(1, 4)).toEqual([
    "report.pdf",
    "2 KB",
    "PDF",
  ]);
  expect(cells("report.pdf")[4]).toMatch(/^20 Jan 2026(,| at) 08:05$/);
});

test("an empty file without an extension shows a dash for its size and no date", () => {
  renderList();
  expect(cells("README").slice(1)).toEqual(["README", "-", "File", ""]);
});

test("rows are the items in order, with the selection and drop target marked", () => {
  renderList({
    selection: {
      ids: new Set(["f1"]),
      tabStop: "f1",
      group: { count: 1, files: 1 },
    },
    dropTargetId: "d1",
  });
  const options = screen.getAllByRole("option");
  expect(options.map((item) => item.dataset.itemId)).toEqual([
    "d1",
    "f1",
    "f2",
  ]);
  expect(option("report.pdf").getAttribute("aria-selected")).toBe("true");
  expect(option("report.pdf").tabIndex).toBe(0);
  expect(option("Trips").getAttribute("aria-selected")).toBe("false");
  expect(option("Trips").dataset.dropTarget).toBe("true");
});

test("a file being opened shows a loader and can have its opening cancelled", async () => {
  const calls = renderList({ opening: new Map([["f1", "t1"]]) });
  expect(option("report.pdf").querySelector("svg animate")).not.toBeNull();
  expect(option("Trips").querySelector("svg animate")).toBeNull();
  await openContextMenu(option("report.pdf"));
  await act(async () =>
    fireEvent.click(screen.getByRole("menuitem", { name: "Cancel opening" })),
  );
  expect(calls.at(-1)).toEqual(["cancelOpen", report]);
});

test("the menu of a selected item acts on the whole selection", async () => {
  renderList({
    selection: {
      ids: new Set(["d1", "f1"]),
      tabStop: "d1",
      group: { count: 2, files: 1 },
    },
  });
  expect(menuItems(await openContextMenu(option("Trips")))).toEqual([
    "Download 1 file",
    "Delete 2 items",
  ]);
});

test("double-clicking a row opens its item", async () => {
  const calls = renderList();
  await act(async () => fireEvent.doubleClick(option("report.pdf")));
  expect(calls).toEqual([["open", report]]);
});
