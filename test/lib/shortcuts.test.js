import { expect, test } from "bun:test";
import { getNextIndex, getShortcut } from "@/lib/shortcuts";

const onMac = (key, modifiers) => getShortcut({ key, ...modifiers }, true);
const onWindows = (key, modifiers) => getShortcut({ key, ...modifiers }, false);

test("every shortcut in the panel is recognised", () => {
  const meta = { metaKey: true };
  const ctrl = { ctrlKey: true };
  for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]) {
    expect(onMac(key)).toBe("move");
  }
  expect(onMac("Enter")).toBe("open");
  expect(onMac("Escape")).toBe("deselect");
  expect(onMac("d")).toBe("theme");
  for (const [key, shortcut] of [
    ["r", "rename"],
    ["d", "download"],
    ["Backspace", "delete"],
    ["k", "search"],
    ["ArrowUp", "parent"],
  ]) {
    expect(onMac(key, meta)).toBe(shortcut);
    expect(onWindows(key, ctrl)).toBe(shortcut);
  }
  for (const key of ["/", "?"]) {
    expect(onMac(key, { ctrlKey: true, shiftKey: true })).toBe("help");
    expect(onWindows(key, { ctrlKey: true, shiftKey: true })).toBe("help");
  }
});

test("other key combinations are left alone", () => {
  expect(onMac("r")).toBeNull();
  expect(onMac("d", { ctrlKey: true })).toBeNull();
  expect(onMac("d", { altKey: true })).toBeNull();
  expect(onMac("d", { metaKey: true, shiftKey: true })).toBeNull();
  expect(onMac("Enter", { metaKey: true })).toBeNull();
  expect(onWindows("d", { metaKey: true })).toBeNull();
  expect(onMac(undefined)).toBeNull();
});

test("keys pressed while composing text are left alone", () => {
  expect(onMac("ArrowDown", { isComposing: true })).toBeNull();
  expect(onMac("Enter", { keyCode: 229 })).toBeNull();
});

test("capital letters from Caps Lock still work", () => {
  expect(onMac("D")).toBe("theme");
  expect(onMac("R", { metaKey: true })).toBe("rename");
});

test("arrow keys move through a grid of 8 items in 3 columns", () => {
  const move = (index, key) => getNextIndex(index, key, 8, 3);
  expect(move(-1, "ArrowUp")).toBe(0);
  expect(move(1, "ArrowRight")).toBe(2);
  expect(move(2, "ArrowRight")).toBe(3);
  expect(move(3, "ArrowLeft")).toBe(2);
  expect(move(1, "ArrowDown")).toBe(4);
  expect(move(4, "ArrowUp")).toBe(1);
  // Down into the shorter last row.
  expect(move(5, "ArrowDown")).toBe(7);
});

test("arrow keys stop at the edges", () => {
  const move = (index, key) => getNextIndex(index, key, 8, 3);
  expect(move(0, "ArrowLeft")).toBe(0);
  expect(move(1, "ArrowUp")).toBe(1);
  expect(move(6, "ArrowDown")).toBe(6);
  expect(move(7, "ArrowRight")).toBe(7);
});
