import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { fireEvent, renderHook } from "@testing-library/react";
import { useShortcuts } from "@/hooks/use-shortcuts";
import { isMac } from "@/lib/utils";

const mod = isMac ? { metaKey: true } : { ctrlKey: true };

function listen(handlers) {
  const hook = renderHook((props) => useShortcuts(props), {
    initialProps: handlers,
  });
  return hook;
}

// Presses a key on `target` and tells whether the browser may still act on it.
const press = (target, key, init = {}) =>
  fireEvent.keyDown(target, { key, bubbles: true, ...init });

const added = [];
afterEach(() => {
  for (const holder of added.splice(0)) holder.remove();
});

function add(html) {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  document.body.append(holder);
  added.push(holder);
  return holder.firstElementChild;
}

test("a shortcut runs its handler and the key does nothing else", () => {
  const open = mock();
  listen({ open });
  expect(press(document.body, "Enter")).toBe(false);
  expect(open).toHaveBeenCalledTimes(1);
  expect(open.mock.calls[0][0].key).toBe("Enter");
});

test("a handler that returns false leaves the key to the browser", () => {
  const search = mock(() => false);
  listen({ search });
  expect(press(document.body, "k", mod)).toBe(true);
  expect(search).toHaveBeenCalledTimes(1);
});

test("a key without a handler, or that is no shortcut, is left alone", () => {
  const open = mock();
  listen({ open });
  expect(press(document.body, "d")).toBe(true);
  expect(press(document.body, "x")).toBe(true);
  expect(open).not.toHaveBeenCalled();
});

test("the latest handlers are used", () => {
  const first = mock();
  const second = mock();
  const { rerender } = listen({ open: first });
  rerender({ open: second });
  press(document.body, "Enter");
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});

test("keys typed in a text field stay there", () => {
  const handlers = {
    theme: mock(),
    open: mock(),
    move: mock(),
    delete: mock(),
  };
  listen(handlers);
  for (const field of [
    add("<input />"),
    add("<textarea></textarea>"),
    add("<select><option>a</option></select>"),
  ]) {
    expect(press(field, "d")).toBe(true);
    expect(press(field, "Enter")).toBe(true);
    expect(press(field, "ArrowLeft")).toBe(true);
    expect(press(field, "Backspace", mod)).toBe(true);
  }
  for (const handler of Object.values(handlers)) {
    expect(handler).not.toHaveBeenCalled();
  }
});

test("up and down lead from a text field to the items", () => {
  const move = mock();
  listen({ move });
  const input = add("<input />");
  expect(press(input, "ArrowDown")).toBe(false);
  expect(press(input, "ArrowUp")).toBe(false);
  expect(move).toHaveBeenCalledTimes(2);
});

test("help, search, rename and download work while typing", () => {
  const handlers = {
    help: mock(),
    search: mock(),
    rename: mock(),
    download: mock(),
  };
  listen(handlers);
  const input = add("<input />");
  press(input, "/", { ctrlKey: true, shiftKey: true });
  press(input, "k", mod);
  press(input, "r", mod);
  press(input, "d", mod);
  for (const handler of Object.values(handlers)) {
    expect(handler).toHaveBeenCalledTimes(1);
  }
});

test("shortcuts wait while a dialog, menu or select is open, but not a tooltip", () => {
  const open = mock();
  listen({ open });
  for (const popup of [
    '<div role="dialog" data-open></div>',
    '<div role="alertdialog" data-open></div>',
    '<div role="menu" data-open></div>',
    '<div data-slot="select-popup" data-open></div>',
  ]) {
    const element = add(popup);
    expect(press(document.body, "Enter")).toBe(true);
    element.remove();
  }
  expect(open).not.toHaveBeenCalled();

  add('<div role="dialog"></div>');
  add('<div role="tooltip" data-open></div>');
  press(document.body, "Enter");
  expect(open).toHaveBeenCalledTimes(1);
});

test("Esc that closes a dialog reaches the dialog and doesn't deselect", () => {
  const deselect = mock();
  listen({ deselect });
  const dialog = add('<div role="dialog" data-open tabindex="-1"></div>');
  const seen = mock();
  dialog.addEventListener("keydown", seen);
  press(dialog, "Escape");
  expect(deselect).not.toHaveBeenCalled();
  expect(seen).toHaveBeenCalledTimes(1);
});

test("a handled key doesn't reach the page", () => {
  const deselect = mock();
  listen({ deselect });
  const area = add("<div></div>");
  const seen = mock();
  area.addEventListener("keydown", seen);
  press(area, "Escape");
  expect(deselect).toHaveBeenCalledTimes(1);
  expect(seen).not.toHaveBeenCalled();
});

test("Ctrl+R never reloads the window, even when rename can't run", () => {
  const rename = mock();
  listen({ rename });
  const dialog = add('<div role="dialog" data-open></div>');
  expect(press(document.body, "r", mod)).toBe(false);
  expect(rename).not.toHaveBeenCalled();
  dialog.remove();
  expect(press(document.body, "r", { ...mod, repeat: true })).toBe(false);
  expect(rename).not.toHaveBeenCalled();
});

test("holding a key down repeats only moving", () => {
  const handlers = { move: mock(), open: mock(), delete: mock() };
  listen(handlers);
  expect(press(document.body, "ArrowRight", { repeat: true })).toBe(false);
  expect(press(document.body, "Enter", { repeat: true })).toBe(true);
  expect(press(document.body, "Backspace", { ...mod, repeat: true })).toBe(
    true,
  );
  expect(handlers.move).toHaveBeenCalledTimes(1);
  expect(handlers.open).not.toHaveBeenCalled();
  expect(handlers.delete).not.toHaveBeenCalled();
});

test("Enter and arrows on a button reached by keyboard belong to the button", () => {
  const handlers = { open: mock(), move: mock(), search: mock() };
  listen(handlers);
  const button = add("<button>Sort</button>");
  const other = add("<button>Other</button>");

  // happy-dom shows every focus as visible, as a browser does when Tab moved it.
  button.focus();
  expect(press(button, "Enter")).toBe(true);
  expect(press(button, "ArrowDown")).toBe(true);
  expect(press(button, "k", mod)).toBe(false);
  expect(handlers.open).not.toHaveBeenCalled();
  expect(handlers.move).not.toHaveBeenCalled();
  expect(handlers.search).toHaveBeenCalledTimes(1);

  // A clicked button doesn't show focus, and the items still get Enter.
  const matches = Element.prototype.matches;
  const clicked = spyOn(Element.prototype, "matches").mockImplementation(
    function (selector) {
      return selector !== ":focus-visible" && matches.call(this, selector);
    },
  );
  try {
    other.focus();
    button.focus();
    expect(press(button, "Enter")).toBe(false);
    expect(handlers.open).toHaveBeenCalledTimes(1);
  } finally {
    // Leaves focus as a click would, as it is before any focus.
    other.focus();
    clicked.mockRestore();
  }
});

test("keys are left alone once the component is gone", () => {
  const open = mock();
  const { unmount } = listen({ open });
  unmount();
  expect(press(document.body, "Enter")).toBe(true);
  expect(open).not.toHaveBeenCalled();
});
