import { expect, test } from "bun:test";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuLinkItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "@/components/ui/menu";
import { click, settle } from "../../helpers/react";

const key = async (target, k) => {
  await act(async () => fireEvent.keyDown(target, { key: k }));
  await settle();
};

async function openMenu(children, props) {
  render(
    <Menu {...props}>
      <MenuTrigger>Actions</MenuTrigger>
      <MenuPopup>{children}</MenuPopup>
    </Menu>,
  );
  await click(screen.getByRole("button", { name: "Actions" }));
  return screen.getByRole("menu");
}

test("opens on its trigger and runs the clicked item, then closes", async () => {
  const ran = [];
  const menu = await openMenu(
    <>
      <MenuItem onClick={() => ran.push("rename")}>Rename</MenuItem>
      <MenuItem variant="destructive" onClick={() => ran.push("delete")}>
        Delete
        <MenuShortcut>⌫</MenuShortcut>
      </MenuItem>
    </>,
  );
  expect(menu.dataset.slot).toBe("menu-popup");
  const items = within(menu).getAllByRole("menuitem");
  expect(items.map((item) => item.dataset.variant)).toEqual([
    "default",
    "destructive",
  ]);
  expect(
    within(items[1]).getByText("⌫").closest("[data-slot=menu-shortcut]"),
  ).not.toBeNull();

  await click(screen.getByRole("menuitem", { name: /Delete/ }));
  expect(ran).toEqual(["delete"]);
  expect(screen.queryByRole("menu")).toBeNull();
});

test("a disabled item can't be run", async () => {
  const ran = [];
  await openMenu(
    <MenuItem disabled onClick={() => ran.push("x")}>
      Share
    </MenuItem>,
  );
  const item = screen.getByRole("menuitem", { name: "Share" });
  expect(item.getAttribute("aria-disabled")).toBe("true");
  await click(item);
  expect(ran).toEqual([]);
});

test("closes on Escape and gives focus back to the trigger", async () => {
  await openMenu(<MenuItem>Rename</MenuItem>);
  await key(screen.getByRole("menu"), "Escape");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Actions" }),
  );
});

test("arrow keys move focus through the items and wrap around", async () => {
  await openMenu(
    <>
      <MenuItem>Open</MenuItem>
      <MenuItem>Rename</MenuItem>
    </>,
  );
  const open = screen.getByRole("menuitem", { name: "Open" });
  const rename = screen.getByRole("menuitem", { name: "Rename" });
  expect(document.activeElement).toBe(open);
  await key(document.activeElement, "ArrowDown");
  expect(document.activeElement).toBe(rename);
  await key(document.activeElement, "ArrowDown");
  expect(document.activeElement).toBe(open);
  await key(document.activeElement, "ArrowUp");
  expect(document.activeElement).toBe(rename);
});

test("a checkbox item ticks and unticks and keeps the menu open", async () => {
  const changes = [];
  await openMenu(
    <MenuCheckboxItem onCheckedChange={(checked) => changes.push(checked)}>
      Show hidden files
    </MenuCheckboxItem>,
  );
  const item = screen.getByRole("menuitemcheckbox", {
    name: "Show hidden files",
  });
  expect(item.getAttribute("aria-checked")).toBe("false");
  await click(item);
  expect(item.getAttribute("aria-checked")).toBe("true");
  await click(item);
  expect(changes).toEqual([true, false]);
  expect(screen.getByRole("menu")).toBeTruthy();
});

test("the switch variant shows a switch track even while unticked", async () => {
  await openMenu(
    <>
      <MenuCheckboxItem variant="switch">Sync</MenuCheckboxItem>
      <MenuCheckboxItem>Pin</MenuCheckboxItem>
    </>,
  );
  const sync = screen.getByRole("menuitemcheckbox", { name: "Sync" });
  const pin = screen.getByRole("menuitemcheckbox", { name: "Pin" });
  // The switch keeps its indicator mounted so the track is drawn when off.
  expect(sync.querySelector("[data-unchecked]")).not.toBeNull();
  expect(sync.classList.contains("grid-cols-[1fr_auto]")).toBe(true);
  expect(pin.querySelector("svg")).toBeNull();
});

test("a radio group picks one value", async () => {
  const picked = [];
  await openMenu(
    <MenuGroup>
      <MenuGroupLabel>Sort by</MenuGroupLabel>
      <MenuRadioGroup
        defaultValue="name"
        onValueChange={(value) => picked.push(value)}
      >
        <MenuRadioItem value="name">Name</MenuRadioItem>
        <MenuRadioItem value="date">Date</MenuRadioItem>
      </MenuRadioGroup>
      <MenuSeparator />
    </MenuGroup>,
  );
  expect(screen.getByRole("group", { name: "Sort by" })).toBeTruthy();
  expect(screen.getByRole("separator").dataset.slot).toBe("menu-separator");
  const name = screen.getByRole("menuitemradio", { name: "Name" });
  const date = screen.getByRole("menuitemradio", { name: "Date" });
  expect(name.getAttribute("aria-checked")).toBe("true");
  await click(date);
  expect(picked).toEqual(["date"]);
  expect(date.getAttribute("aria-checked")).toBe("true");
  expect(name.getAttribute("aria-checked")).toBe("false");
});

test("a submenu opens from its trigger", async () => {
  await openMenu(
    <MenuSub>
      <MenuSubTrigger inset>Move to</MenuSubTrigger>
      <MenuSubPopup>
        <MenuItem>Photos</MenuItem>
      </MenuSubPopup>
    </MenuSub>,
  );
  const trigger = screen.getByRole("menuitem", { name: "Move to" });
  expect(trigger.dataset.slot).toBe("menu-sub-trigger");
  expect(trigger.hasAttribute("data-inset")).toBe(true);
  await click(trigger);
  const menus = screen.getAllByRole("menu");
  expect(menus).toHaveLength(2);
  expect(
    within(menus[1]).getByRole("menuitem", { name: "Photos" }),
  ).toBeTruthy();
});

test("a link item is a link inside the menu", async () => {
  await openMenu(<MenuLinkItem href="#help">Help</MenuLinkItem>);
  const link = screen.getByRole("menuitem", { name: "Help" });
  expect(link.tagName).toBe("A");
  expect(link.getAttribute("href")).toBe("#help");
  expect(link.dataset.slot).toBe("menu-link-item");
});

test("a controlled menu follows its open prop", async () => {
  const asked = [];
  render(
    <Menu open={false} onOpenChange={(open) => asked.push(open)}>
      <MenuTrigger>Actions</MenuTrigger>
      <MenuPopup>
        <MenuItem>Rename</MenuItem>
      </MenuPopup>
    </Menu>,
  );
  await click(screen.getByRole("button", { name: "Actions" }));
  expect(asked).toEqual([true]);
  expect(screen.queryByRole("menu")).toBeNull();
});
