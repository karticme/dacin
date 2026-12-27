import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { fireEvent, renderHook } from "@testing-library/react";
import { useRectSelect } from "@/hooks/use-rect-select";
import { isMac } from "@/lib/utils";
import { settle } from "../helpers/react";

const mod = isMac ? { metaKey: true } : { ctrlKey: true };
const spies = [];
const added = [];

// happy-dom lays nothing out. The area is 400 × 300 on screen with a 10 px scrollbar on the right
// and 1000 px of content; its items are 100 px squares in two columns, 20 px apart.
const AREA = { width: 400, height: 300, clientWidth: 390, scrollHeight: 1000 };

function layOut(area) {
  let scrollTop = 0;
  Object.defineProperties(area, {
    clientWidth: { value: AREA.clientWidth },
    clientHeight: { value: AREA.height },
    scrollWidth: { value: AREA.clientWidth },
    scrollHeight: { value: AREA.scrollHeight },
    // A browser keeps scrolling within the content.
    scrollTop: {
      get: () => scrollTop,
      set: (value) => {
        scrollTop = Math.min(
          Math.max(value, 0),
          AREA.scrollHeight - AREA.height,
        );
      },
    },
  });
}

beforeEach(() => {
  const rect = spyOn(Element.prototype, "getBoundingClientRect");
  rect.mockImplementation(function () {
    const at = (left, top, width, height) => ({
      left,
      top,
      width,
      height,
      x: left,
      y: top,
      right: left + width,
      bottom: top + height,
    });
    const area = this.closest("[data-area]");
    if (area === this) return at(0, 0, AREA.width, AREA.height);
    const index = [...area.querySelectorAll("[data-item-id]")].indexOf(this);
    const column = index % 2;
    const row = Math.floor(index / 2);
    return at(10 + column * 120, 10 + row * 120 - area.scrollTop, 100, 100);
  });
  spies.push(rect);
});

afterEach(async () => {
  // Ends any drag a failed test left running, and lets the swallowing of its click run out.
  fireEvent.pointerUp(window);
  await settle();
  for (const spy of spies.splice(0)) spy.mockRestore();
  for (const element of added.splice(0)) element.remove();
});

const itemHtml = (id) =>
  `<div data-item-id="${id}"><span data-drag-handle>${id}</span></div>`;

function setup({
  ids = ["a", "b", "c", "d"],
  base = { ids: [], anchor: null },
} = {}) {
  const select = mock();
  const area = document.createElement("div");
  area.dataset.area = "";
  area.innerHTML = ids.map(itemHtml).join("");
  layOut(area);
  document.body.append(area);
  added.push(area);
  const hook = renderHook((props) => useRectSelect(props), {
    initialProps: { items: ids, base, select },
  });
  area.addEventListener("pointerdown", (event) =>
    hook.result.current.onPointerDown(event),
  );
  const clicks = mock();
  area.addEventListener("click", clicks);
  return { hook, area, select, clicks };
}

const box = () => document.querySelector(".pointer-events-none.fixed");
const down = (area, x, y, init = {}) =>
  fireEvent.pointerDown(area, { button: 0, clientX: x, clientY: y, ...init });
const move = (x, y, buttons = 1) =>
  fireEvent.pointerMove(window, { clientX: x, clientY: y, buttons });
const up = () => fireEvent.pointerUp(window);

test("the box waits hidden on the page while the hook is used, and goes with it", () => {
  const { hook } = setup();
  expect(box().style.visibility).toBe("");
  hook.unmount();
  expect(box()).toBeNull();
});

test("dragging from empty space selects the items under the box", () => {
  const { hook, area, select, clicks } = setup();
  down(area, 5, 45);
  move(150, 60);
  expect(select.mock.calls).toEqual([[{ ids: ["a", "b"], anchor: "a" }]]);
  expect(hook.result.current.selecting.current).toBe(true);
  expect(box().style.visibility).toBe("visible");
  expect(box().style).toMatchObject({
    left: "5px",
    top: "45px",
    width: "145px",
    height: "15px",
  });

  up();
  expect(hook.result.current.selecting.current).toBe(false);
  expect(box().style.visibility).toBe("");
  // The release's click doesn't clear the selection.
  expect(fireEvent.click(area)).toBe(false);
  expect(clicks).not.toHaveBeenCalled();
});

test("the selection is reported only when it changes", () => {
  const { area, select } = setup();
  down(area, 5, 45);
  move(150, 60);
  move(152, 62);
  move(50, 60);
  move(150, 200);
  expect(select.mock.calls.map(([selection]) => selection.ids)).toEqual([
    ["a", "b"],
    ["a"],
    ["a", "b", "c", "d"],
  ]);
  up();
});

test("a press that moves less than 5 pixels selects nothing and keeps its click", () => {
  const { hook, area, select, clicks } = setup();
  down(area, 5, 45);
  move(8, 48);
  up();
  fireEvent.click(area);
  expect(select).not.toHaveBeenCalled();
  expect(hook.result.current.selecting.current).toBe(false);
  expect(clicks).toHaveBeenCalledTimes(1);
});

test("with Shift or the main modifier the items are added to the selection", () => {
  for (const keys of [{ shiftKey: true }, mod]) {
    const { area, select } = setup({ base: { ids: ["d"], anchor: "d" } });
    down(area, 5, 45, keys);
    move(150, 60);
    expect(select).toHaveBeenLastCalledWith({
      ids: ["d", "a", "b"],
      anchor: "d",
    });
    up();
  }
});

test("without them the box starts a new selection", () => {
  const { area, select } = setup({ base: { ids: ["d"], anchor: "d" } });
  down(area, 5, 45);
  move(150, 60);
  expect(select).toHaveBeenLastCalledWith({ ids: ["a", "b"], anchor: "a" });
  up();
});

test("Esc puts the selection back, keeps the key from the page and swallows the release click", () => {
  const base = { ids: ["d"], anchor: "d" };
  const { hook, area, select, clicks } = setup({ base });
  const keys = mock();
  area.addEventListener("keydown", keys);
  down(area, 5, 45);
  move(150, 60);

  fireEvent.keyDown(area, { key: "Escape" });
  expect(select).toHaveBeenLastCalledWith(base);
  expect(keys).not.toHaveBeenCalled();
  expect(box().style.visibility).toBe("");
  expect(hook.result.current.selecting.current).toBe(false);

  // Moving on selects nothing more until the release.
  const count = select.mock.calls.length;
  move(150, 200);
  expect(select).toHaveBeenCalledTimes(count);
  up();
  fireEvent.click(area);
  expect(clicks).not.toHaveBeenCalled();
});

test("a press on an item's icon or name, on the scrollbar, or with the right button selects nothing", () => {
  const { area, select } = setup();
  down(area.querySelector("[data-drag-handle]"), 50, 50);
  move(150, 200);
  up();
  // The scrollbar is the 10 px right of the content.
  down(area, 395, 50);
  move(150, 200);
  up();
  down(area, 5, 45, { button: 2 });
  move(150, 200);
  up();
  expect(select).not.toHaveBeenCalled();
});

test("a press in an item menu, outside the area, selects nothing", () => {
  const { hook, area, select } = setup();
  const menu = document.createElement("div");
  document.body.append(menu);
  added.push(menu);
  // React passes presses in a portal on to the area.
  hook.result.current.onPointerDown({
    currentTarget: area,
    target: menu,
    button: 0,
    clientX: 5,
    clientY: 45,
  });
  move(150, 200);
  up();
  expect(select).not.toHaveBeenCalled();
});

test("a drag whose release was missed ends where the button was last held", () => {
  const { hook, area, select } = setup();
  down(area, 5, 45);
  move(150, 60);
  move(150, 200, 0);
  expect(select.mock.calls.map(([selection]) => selection.ids)).toEqual([
    ["a", "b"],
  ]);
  expect(hook.result.current.selecting.current).toBe(false);
});

test("the area scrolls while the pointer is near its bottom edge, and the box grows with it", async () => {
  const { area, select } = setup({
    ids: ["a", "b", "c", "d", "e", "f", "g", "h"],
  });
  down(area, 5, 45);
  move(150, 290);
  await settle(100);
  expect(area.scrollTop).toBeGreaterThan(0);
  // Items below the window come into the box as it scrolls.
  expect(select.mock.lastCall[0].ids).toContain("e");

  up();
  const stopped = area.scrollTop;
  await settle(50);
  expect(area.scrollTop).toBe(stopped);
});

test("the box stays inside the area's content", () => {
  const { area } = setup();
  down(area, 5, 45);
  move(-200, 900);
  expect(box().style).toMatchObject({
    left: "0px",
    top: "45px",
    height: "255px",
  });
  up();
});

test("items shown while dragging are measured again", () => {
  const { hook, area, select } = setup();
  down(area, 5, 45);
  move(250, 255);
  expect(select).toHaveBeenLastCalledWith({
    ids: ["a", "b", "c", "d"],
    anchor: "a",
  });

  area.insertAdjacentHTML("beforeend", itemHtml("e"));
  hook.rerender({
    items: ["a", "b", "c", "d", "e"],
    base: { ids: [], anchor: null },
    select,
  });
  expect(select).toHaveBeenLastCalledWith({
    ids: ["a", "b", "c", "d", "e"],
    anchor: "a",
  });
  up();
});
