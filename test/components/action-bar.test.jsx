import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import ActionBar from "@/components/action-bar";
import { Tabs } from "@/components/ui/tabs";
import { click, pick, settle } from "../helpers/react";

// The bar's view tabs belong to the page's tabs, which also hold the grid and the list.
async function renderBar(props = {}) {
  const calls = [];
  const record =
    (name) =>
    (...args) =>
      calls.push([name, args[0]]);
  render(
    <Tabs defaultValue="grid" onValueChange={record("view")}>
      <ActionBar
        currentFolderName="Trips"
        sortOrder="name"
        onSortChange={record("sort")}
        onGoBack={record("back")}
        onGoForward={record("forward")}
        {...props}
      />
    </Tabs>,
  );
  await settle();
  return calls;
}

// Back and Forward are the bar's only plain buttons.
const historyButtons = () => screen.getAllByRole("button");

test("the bar is titled with the open folder", async () => {
  await renderBar();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Trips");
});

test("a folder name defaults to Folder", async () => {
  await renderBar({ currentFolderName: undefined });
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Folder");
});

test("back and forward only work where there is history", async () => {
  const calls = await renderBar();
  const [back, forward] = historyButtons();
  expect(back.disabled).toBe(true);
  expect(forward.disabled).toBe(true);
  await click(back);
  expect(calls).toEqual([]);
});

test("back and forward go through the folders viewed before", async () => {
  const calls = await renderBar({ canGoBack: true, canGoForward: true });
  const [back, forward] = historyButtons();
  await click(back);
  await click(forward);
  expect(calls.map(([name]) => name)).toEqual(["back", "forward"]);
});

test("the sort order shows and can be changed", async () => {
  const calls = await renderBar();
  const sort = screen.getByRole("combobox");
  expect(sort.textContent).toBe("Name");
  await pick(sort, "Size");
  expect(calls).toEqual([["sort", "size"]]);
});

test("every sort order is offered", async () => {
  await renderBar();
  await click(screen.getByRole("combobox"));
  expect(
    screen.getAllByRole("option").map((option) => option.textContent),
  ).toEqual(["Name", "Type", "Size", "Created"]);
});

test("the items can be viewed as a grid or a list", async () => {
  const calls = await renderBar();
  const [grid, list] = screen.getAllByRole("tab");
  expect(grid.getAttribute("aria-selected")).toBe("true");
  await click(list);
  expect(calls).toEqual([["view", "list"]]);
  expect(list.getAttribute("aria-selected")).toBe("true");
});

test("sorting and the view are off while there is nothing to show", async () => {
  const calls = await renderBar({ disabled: true });
  expect(screen.getByRole("combobox").disabled).toBe(true);
  for (const tab of screen.getAllByRole("tab"))
    expect(tab.getAttribute("aria-disabled")).toBe("true");
  await click(screen.getAllByRole("tab")[1]);
  expect(calls).toEqual([]);
});

test("the icon-only buttons are named for screen readers", async () => {
  await renderBar();
  expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Forward" })).toBeTruthy();
  expect(screen.getByRole("tab", { name: "View as Grid" })).toBeTruthy();
  expect(screen.getByRole("tab", { name: "View as List" })).toBeTruthy();
});
