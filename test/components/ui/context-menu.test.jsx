import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuGroup,
  ContextMenuGroupLabel,
  ContextMenuItem,
  ContextMenuLinkItem,
  ContextMenuPopup,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubPopup,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { click, settle } from "../../helpers/react";

function FileMenu({ onAction = () => {}, onSort = () => {}, ...props }) {
  return (
    <ContextMenu {...props}>
      <ContextMenuTrigger className="size-40">report.pdf</ContextMenuTrigger>
      <ContextMenuPopup className="w-56">
        <ContextMenuGroup>
          <ContextMenuGroupLabel inset>File</ContextMenuGroupLabel>
          <ContextMenuItem onClick={() => onAction("open")}>
            Open
            <ContextMenuShortcut>⌘O</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem inset onClick={() => onAction("copy")}>
            Copy
          </ContextMenuItem>
          <ContextMenuItem
            variant="destructive"
            onClick={() => onAction("delete")}
          >
            Delete
          </ContextMenuItem>
          <ContextMenuItem disabled onClick={() => onAction("share")}>
            Share
          </ContextMenuItem>
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuCheckboxItem>Show hidden</ContextMenuCheckboxItem>
        <ContextMenuCheckboxItem variant="switch" defaultChecked>
          Thumbnails
        </ContextMenuCheckboxItem>
        <ContextMenuRadioGroup defaultValue="name" onValueChange={onSort}>
          <ContextMenuRadioItem value="name">By name</ContextMenuRadioItem>
          <ContextMenuRadioItem value="date">By date</ContextMenuRadioItem>
        </ContextMenuRadioGroup>
        <ContextMenuLinkItem href="/help">Help</ContextMenuLinkItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger>Move to</ContextMenuSubTrigger>
          <ContextMenuSubPopup>
            <ContextMenuItem onClick={() => onAction("move")}>
              Photos
            </ContextMenuItem>
          </ContextMenuSubPopup>
        </ContextMenuSub>
      </ContextMenuPopup>
    </ContextMenu>
  );
}

async function openMenu() {
  await act(async () => {
    fireEvent.contextMenu(screen.getByText("report.pdf"));
  });
  await settle();
  return screen.getByRole("menu");
}

const item = (name) => screen.getByRole("menuitem", { name });

const press = (key) =>
  act(async () => {
    fireEvent.keyDown(document.activeElement, { key });
  });

test("the menu is closed until the trigger is right-clicked", async () => {
  render(<FileMenu />);
  const trigger = screen.getByText("report.pdf");
  expect(trigger.dataset.slot).toBe("context-menu-trigger");
  expect(trigger.className).toBe("size-40");
  expect(screen.queryByRole("menu")).toBeNull();
  const menu = await openMenu();
  expect(menu.dataset.slot).toBe("context-menu-popup");
  expect(menu.className.split(" ")).toContain("w-56");
  expect(trigger.hasAttribute("data-popup-open")).toBe(true);
});

test("the menu shows its parts with their roles and slots", async () => {
  render(<FileMenu />);
  await openMenu();
  const open = item(/Open/);
  expect(open.dataset.slot).toBe("context-menu-item");
  expect(open.dataset.variant).toBe("default");
  expect(screen.getByText("⌘O").dataset.slot).toBe("context-menu-shortcut");
  expect(screen.getByText("⌘O").tagName).toBe("KBD");
  expect(item("Copy").hasAttribute("data-inset")).toBe(true);
  expect(item("Delete").dataset.variant).toBe("destructive");
  expect(screen.getByText("File").dataset.slot).toBe("context-menu-label");
  expect(screen.getByRole("group", { name: "File" }).dataset.slot).toBe(
    "context-menu-group",
  );
  expect(screen.getByRole("separator").dataset.slot).toBe(
    "context-menu-separator",
  );
  const help = item("Help");
  expect(help.tagName).toBe("A");
  expect(help.getAttribute("href")).toBe("/help");
  expect(help.dataset.slot).toBe("context-menu-link-item");
});

test("choosing an item runs it and closes the menu", async () => {
  const actions = [];
  render(<FileMenu onAction={(action) => actions.push(action)} />);
  await openMenu();
  await click(item(/Open/));
  expect(actions).toEqual(["open"]);
  expect(screen.queryByRole("menu")).toBeNull();
});

test("a disabled item can't be chosen", async () => {
  const actions = [];
  render(<FileMenu onAction={(action) => actions.push(action)} />);
  await openMenu();
  expect(item("Share").getAttribute("aria-disabled")).toBe("true");
  await click(item("Share"));
  expect(actions).toEqual([]);
  expect(screen.getByRole("menu")).toBeTruthy();
});

test("Escape closes the menu", async () => {
  const changes = [];
  render(<FileMenu onOpenChange={(open) => changes.push(open)} />);
  await openMenu();
  await press("Escape");
  await settle();
  expect(screen.queryByRole("menu")).toBeNull();
  expect(changes).toEqual([true, false]);
});

test("arrow keys move the highlight and Enter chooses", async () => {
  const actions = [];
  render(<FileMenu onAction={(action) => actions.push(action)} />);
  const menu = await openMenu();
  await act(async () => menu.focus());
  await press("ArrowDown");
  expect(item(/Open/).hasAttribute("data-highlighted")).toBe(true);
  await press("ArrowDown");
  expect(item("Copy").hasAttribute("data-highlighted")).toBe(true);
  expect(item(/Open/).hasAttribute("data-highlighted")).toBe(false);
  await press("Enter");
  await settle();
  expect(actions).toEqual(["copy"]);
  expect(screen.queryByRole("menu")).toBeNull();
});

test("checkbox items toggle and keep the menu open", async () => {
  render(<FileMenu />);
  await openMenu();
  const hidden = screen.getByRole("menuitemcheckbox", { name: "Show hidden" });
  expect(hidden.dataset.slot).toBe("context-menu-checkbox-item");
  expect(hidden.getAttribute("aria-checked")).toBe("false");
  await click(hidden);
  expect(hidden.getAttribute("aria-checked")).toBe("true");
  expect(hidden.querySelector("svg")).not.toBeNull();
  const thumbnails = screen.getByRole("menuitemcheckbox", {
    name: "Thumbnails",
  });
  expect(thumbnails.getAttribute("aria-checked")).toBe("true");
  expect(thumbnails.className).toContain("grid-cols-[1fr_auto]");
  await click(thumbnails);
  expect(thumbnails.getAttribute("aria-checked")).toBe("false");
});

test("radio items pick one value", async () => {
  const sorts = [];
  render(<FileMenu onSort={(value) => sorts.push(value)} />);
  await openMenu();
  const byDate = screen.getByRole("menuitemradio", { name: "By date" });
  expect(byDate.dataset.slot).toBe("context-menu-radio-item");
  await click(byDate);
  expect(sorts).toEqual(["date"]);
  expect(byDate.getAttribute("aria-checked")).toBe("true");
  expect(
    screen
      .getByRole("menuitemradio", { name: "By name" })
      .getAttribute("aria-checked"),
  ).toBe("false");
});

test("a submenu opens from its trigger and its items can be chosen", async () => {
  const actions = [];
  render(<FileMenu onAction={(action) => actions.push(action)} />);
  await openMenu();
  const moveTo = item("Move to");
  expect(moveTo.dataset.slot).toBe("context-menu-sub-trigger");
  expect(moveTo.getAttribute("aria-haspopup")).toBe("menu");
  expect(moveTo.getAttribute("aria-expanded")).toBe("false");
  await click(moveTo);
  expect(moveTo.getAttribute("aria-expanded")).toBe("true");
  const submenu = screen
    .getAllByRole("menu")
    .find((menu) => menu.dataset.slot === "context-menu-sub-content");
  expect(submenu).toBeTruthy();
  await click(item("Photos"));
  expect(actions).toEqual(["move"]);
  expect(screen.queryByRole("menu")).toBeNull();
});
