import { expect, test } from "bun:test";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import ViewContextMenu from "@/components/view/view-context-menu";
import { click } from "../../helpers/react";
import { menuItems, openContextMenu } from "../../helpers/components-menu";

const file = { id: "f1", name: "report.pdf", size: 100 };
const folder = { id: "d1", name: "Trips", type: "folder" };

// Renders one item and records every call its callbacks get, as [name, ...args].
function renderItem(props = {}) {
  const calls = [];
  const record =
    (name) =>
    (...args) =>
      calls.push([name, ...args]);
  const { container } = render(
    <ViewContextMenu
      item={file}
      selected={false}
      tabStop={false}
      onSelect={record("select")}
      onOpen={record("open")}
      onCancelOpen={record("cancelOpen")}
      onRename={record("rename")}
      onDelete={record("delete")}
      onDownload={record("download")}
      {...props}
    >
      <div>{(props.item ?? file).name}</div>
    </ViewContextMenu>,
  );
  return { calls, option: within(container).getByRole("option") };
}

test("an item is an option that says whether it is selected", () => {
  renderItem({ selected: true, tabStop: true });
  const option = screen.getByRole("option", { name: "report.pdf" });
  expect(option.getAttribute("aria-selected")).toBe("true");
  expect(option.tabIndex).toBe(0);
});

test("only the item Tab leads to can be reached with Tab", () => {
  const { option } = renderItem({ selected: false, tabStop: false });
  expect(option.getAttribute("aria-selected")).toBe("false");
  expect(option.tabIndex).toBe(-1);
});

test("a click selects the item and a double click opens it", async () => {
  const { calls, option } = renderItem();
  await click(option);
  await act(async () => fireEvent.doubleClick(option));
  expect(calls[0][0]).toBe("select");
  expect(calls[0][1]).toBe("f1");
  // The click itself goes along, so Command and Shift can change the selection.
  expect(calls[0][2].type).toBe("click");
  expect(calls.at(-1)).toEqual(["open", file]);
});

test("an item reached with Tab is selected", async () => {
  const { calls, option } = renderItem({ tabStop: true });
  // happy-dom counts every focus as visible, as a focus by Tab is.
  await act(async () => option.focus());
  expect(calls).toEqual([["select", "f1"]]);
});

test("a folder takes dropped items and a file doesn't", () => {
  const { option: folderOption } = renderItem({
    item: folder,
    dropTarget: true,
  });
  expect(folderOption.dataset.dropFolder).toBe("d1");
  expect(folderOption.dataset.dropTarget).toBe("true");
  const { option: fileOption } = renderItem({ item: file });
  expect(fileOption.dataset.dropFolder).toBeUndefined();
  expect(fileOption.dataset.dropTarget).toBeUndefined();
  expect(fileOption.dataset.itemId).toBe("f1");
});

test("the menu of a file selects it and offers everything for it", async () => {
  const { calls, option } = renderItem();
  const menu = await openContextMenu(option);
  expect(calls).toEqual([["select", "f1"]]);
  expect(menuItems(menu)).toEqual(["Open", "Rename", "Download", "Delete"]);
});

test.each([
  ["Open", "open"],
  ["Rename", "rename"],
  ["Download", "download"],
  ["Delete", "delete"],
])(
  "%s in the menu acts on the item and closes the menu",
  async (label, name) => {
    const { calls, option } = renderItem();
    await openContextMenu(option);
    await click(screen.getByRole("menuitem", { name: label }));
    expect(calls.at(-1)).toEqual([name, file]);
    expect(screen.queryByRole("menu")).toBeNull();
  },
);

test("a folder can't be downloaded", async () => {
  const { option } = renderItem({ item: folder });
  const menu = await openContextMenu(option);
  expect(menuItems(menu)).toEqual(["Open", "Rename", "Delete"]);
});

test("a file being opened can have its opening cancelled instead", async () => {
  const { calls, option } = renderItem({ opening: true });
  const menu = await openContextMenu(option);
  expect(menuItems(menu)).toEqual([
    "Cancel opening",
    "Rename",
    "Download",
    "Delete",
  ]);
  await click(screen.getByRole("menuitem", { name: "Cancel opening" }));
  expect(calls.at(-1)).toEqual(["cancelOpen", file]);
});

test("the menu of several selected items acts on all of them, counting them", async () => {
  const { calls, option } = renderItem({
    selected: true,
    group: { count: 3, files: 2 },
  });
  const menu = await openContextMenu(option);
  expect(menuItems(menu)).toEqual(["Download 2 files", "Delete 3 items"]);
  await click(screen.getByRole("menuitem", { name: "Delete 3 items" }));
  expect(calls.at(-1)).toEqual(["delete", file]);
});

test("several selected folders can only be deleted", async () => {
  const { option } = renderItem({
    item: folder,
    selected: true,
    group: { count: 2, files: 0 },
  });
  expect(menuItems(await openContextMenu(option))).toEqual(["Delete 2 items"]);
});

test("one file in a selection of several is counted in the singular", async () => {
  const { option } = renderItem({
    selected: true,
    group: { count: 2, files: 1 },
  });
  expect(menuItems(await openContextMenu(option))).toEqual([
    "Download 1 file",
    "Delete 2 items",
  ]);
});

test("a selection of one is treated as the item alone", async () => {
  const { option } = renderItem({
    selected: true,
    group: { count: 1, files: 1 },
  });
  expect(menuItems(await openContextMenu(option))).toEqual([
    "Open",
    "Rename",
    "Download",
    "Delete",
  ]);
});
