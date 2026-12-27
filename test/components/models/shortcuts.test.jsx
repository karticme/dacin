import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import ShortcutsModal, { MOD } from "@/components/models/shortcuts";
import { isMac } from "@/lib/utils";
import { click, settle } from "../../helpers/react";

async function renderDrawer(open = true) {
  const calls = [];
  render(
    <ShortcutsModal open={open} onOpenChange={(value) => calls.push(value)} />,
  );
  await settle();
  return calls;
}

const keysOf = (label) =>
  [...screen.getByText(label).parentElement.querySelectorAll("kbd")].map(
    (key) => key.textContent,
  );

test("every shortcut is listed with its keys, under its category", async () => {
  await renderDrawer();
  const drawer = screen.getByRole("dialog", { name: "Shortcuts" });
  expect(drawer.textContent).toContain(
    "Keyboard shortcuts for navigating Dacin.",
  );
  for (const category of ["Navigation", "Actions", "Search", "Theme"])
    expect(screen.getByText(category)).toBeTruthy();
  const shortcuts = {
    "Move selection": ["↑", "↓", "←", "→"],
    "Open item": ["↵"],
    "Go to parent folder": [`${MOD}↑`],
    "Show shortcuts": [isMac ? "\u2303\u21E7/" : "Ctrl+Shift+/"],
    "Rename selected": [`${MOD}R`],
    "Download selected": [`${MOD}D`],
    "Delete selected": [`${MOD}⌫`],
    "Focus search": [`${MOD}K`],
    "Clear search": ["Esc"],
    Deselect: ["Esc"],
    "Toggle Theme": ["D"],
  };
  for (const [label, keys] of Object.entries(shortcuts))
    expect(keysOf(label)).toEqual(keys);
  expect(drawer.querySelectorAll("kbd")).toHaveLength(14);
});

test("close closes the drawer", async () => {
  const calls = await renderDrawer();
  await click(screen.getByRole("button", { name: "Close" }));
  expect(calls[0]).toBe(false);
});

test("nothing shows while it is closed", async () => {
  await renderDrawer(false);
  expect(screen.queryByRole("dialog")).toBeNull();
});
