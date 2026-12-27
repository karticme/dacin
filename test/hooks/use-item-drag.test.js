import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { act, fireEvent, renderHook } from "@testing-library/react";
import {
  DRAG_DISTANCE,
  blockTextSelection,
  swallowNextClick,
  useItemDrag,
} from "@/hooks/use-item-drag";
import { settle } from "../helpers/react";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const spies = [];
const added = [];

beforeEach(() => {
  // happy-dom lays nothing out: every thumbnail is 100 px square, in a row in an 800 × 600 area.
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
    if (this.dataset?.area !== undefined) return at(0, 0, 800, 600);
    const item = this.closest("[data-item-id]");
    const index = item ? [...item.parentNode.children].indexOf(item) : 0;
    return at(10 + 110 * index, 10, 100, 100);
  });
  // A browser marks an animation's `finished` as handled; happy-dom rejects it unhandled on cancel.
  const animate = Element.prototype.animate;
  const handled = spyOn(Element.prototype, "animate").mockImplementation(
    function (...args) {
      const animation = animate.apply(this, args);
      animation.finished.catch(() => {});
      return animation;
    },
  );
  spies.push(rect, handled);
});

afterEach(async () => {
  // Ends any drag a failed test left running, and lets the swallowing of its click run out.
  fireEvent.pointerUp(window);
  await settle();
  for (const spy of spies.splice(0)) spy.mockRestore();
  for (const element of added.splice(0)) element.remove();
});

// Items a and b are selected; f is a folder item, and "Top" is the top level.
function setup({
  start = (id) => [id],
  canDrop = () => true,
  drop = mock(),
} = {}) {
  const hook = renderHook(() => useItemDrag({ start, canDrop, drop }));
  const area = document.createElement("div");
  area.dataset.area = "";
  area.innerHTML = `
    <div data-item-id="a" data-selected="true"><span data-drag-handle><img src="a.webp"></span><span>a.png</span></div>
    <div data-item-id="b" data-selected="true"><span data-drag-handle><img src="b.webp"></span></div>
    <div data-item-id="c"><span data-drag-handle><img src="c.webp"></span></div>
    <div data-item-id="f" data-drop-folder="f"><span data-drag-handle><img src="f.webp"></span></div>
    <div data-drop-folder="">Top</div>`;
  document.body.append(area);
  added.push(area);
  area.addEventListener("pointerdown", (event) =>
    hook.result.current.onPointerDown(event),
  );
  const handle = (id) =>
    area.querySelector(`[data-item-id="${id}"] [data-drag-handle]`);
  const folder = (id) => area.querySelector(`[data-drop-folder="${id}"]`);
  const clicks = mock();
  area.addEventListener("click", clicks);
  return { hook, area, handle, folder, drop, clicks };
}

const preview = () => document.querySelector(".pointer-events-none.fixed");
const down = (element, init = {}) =>
  act(() => {
    fireEvent.pointerDown(element, {
      button: 0,
      clientX: 50,
      clientY: 50,
      ...init,
    });
  });
const move = (element, x, y, buttons = 1) =>
  act(() => {
    fireEvent.pointerMove(element, { clientX: x, clientY: y, buttons });
  });
const up = (element) =>
  act(() => {
    fireEvent.pointerUp(element, { clientX: 60, clientY: 60 });
  });

test("the preview waits hidden on the page while the hook is used, and goes with it", () => {
  const { hook } = setup();
  expect(preview()).not.toBeNull();
  expect(preview().inert).toBe(true);
  expect(preview().style.opacity).toBe("");
  hook.unmount();
  expect(preview()).toBeNull();
});

test(`a press that moves less than ${DRAG_DISTANCE} pixels stays a click`, async () => {
  const start = mock((id) => [id]);
  const { handle, drop, clicks } = setup({ start });
  await down(handle("a"));
  await move(handle("a"), 53, 53);
  await up(handle("a"));
  fireEvent.click(handle("a"));
  expect(start).not.toHaveBeenCalled();
  expect(drop).not.toHaveBeenCalled();
  expect(clicks).toHaveBeenCalledTimes(1);
});

test("dragging items onto a folder drops them there", async () => {
  const start = mock(() => ["item a", "item b"]);
  const canDrop = mock(() => true);
  const { hook, handle, folder, drop, clicks } = setup({ start, canDrop });

  await down(handle("a"));
  await move(folder("f"), 60, 60);
  expect(start).toHaveBeenCalledWith("a");
  expect(canDrop).toHaveBeenCalledWith(["item a", "item b"], "f");
  expect(hook.result.current.target).toBe("f");
  expect(hook.result.current.moving.current).toBe(true);
  // The preview follows the pointer from where the item was grabbed.
  expect(preview().style.opacity).toBe("1");
  expect(preview().style.translate).toBe("20px 20px");

  await up(folder("f"));
  expect(drop).toHaveBeenCalledWith(["item a", "item b"], "f");
  expect(hook.result.current.target).toBeNull();
  expect(hook.result.current.moving.current).toBe(false);
  expect(preview().style.opacity).toBe("");

  // The release's click selects nothing.
  const click = fireEvent.click(handle("a"));
  expect(click).toBe(false);
  expect(clicks).not.toHaveBeenCalled();
});

test("items can be dropped on the top level", async () => {
  const { hook, handle, folder, drop } = setup();
  await down(handle("c"));
  await move(folder(""), 60, 60);
  expect(hook.result.current.target).toBe("");
  await up(folder(""));
  expect(drop).toHaveBeenCalledWith(["c"], "");
});

test("a folder that can't take the items isn't a target, and nothing drops there", async () => {
  const canDrop = (items, folderId) => folderId !== "f";
  const { hook, handle, folder, drop } = setup({ canDrop });
  await down(handle("a"));
  await move(folder("f"), 60, 60);
  expect(hook.result.current.target).toBeNull();
  await up(folder("f"));
  expect(drop).not.toHaveBeenCalled();
});

test("leaving a folder clears the target, and releasing elsewhere drops nothing", async () => {
  const { hook, area, handle, folder, drop } = setup();
  await down(handle("a"));
  await move(folder("f"), 60, 60);
  expect(hook.result.current.target).toBe("f");
  await move(area, 70, 70);
  expect(hook.result.current.target).toBeNull();
  await up(area);
  expect(drop).not.toHaveBeenCalled();
  expect(hook.result.current.moving.current).toBe(false);
});

test("items not dropped fly back, then the preview hides", async () => {
  const { handle, area } = setup();
  await down(handle("a"));
  await move(area, 60, 60);
  await up(area);
  expect(preview().style.opacity).toBe("1");
  await settle(300);
  expect(preview().style.opacity).toBe("");
});

test("Esc cancels the drag, keeps the key from the page and swallows the release click", async () => {
  const { hook, area, handle, folder, drop, clicks } = setup();
  const keys = mock();
  area.addEventListener("keydown", keys);
  await down(handle("a"));
  await move(folder("f"), 60, 60);

  await act(() => {
    fireEvent.keyDown(area, { key: "Escape" });
  });
  expect(keys).not.toHaveBeenCalled();
  expect(hook.result.current.target).toBeNull();
  expect(hook.result.current.moving.current).toBe(false);

  // Moving on does nothing until the release.
  await move(folder("f"), 65, 65);
  expect(hook.result.current.target).toBeNull();
  await up(folder("f"));
  expect(drop).not.toHaveBeenCalled();
  fireEvent.click(handle("a"));
  expect(clicks).not.toHaveBeenCalled();
});

test("Esc without a drag is left to the page", async () => {
  const { area, handle } = setup();
  const keys = mock();
  area.addEventListener("keydown", keys);
  await down(handle("a"));
  fireEvent.keyDown(area, { key: "Escape" });
  expect(keys).toHaveBeenCalledTimes(1);
});

test("a drag whose release was missed ends without dropping", async () => {
  const { hook, handle, folder, drop } = setup();
  await down(handle("a"));
  await move(folder("f"), 60, 60);
  // The app lost focus mid-drag and the button came up elsewhere.
  await move(folder("f"), 70, 70, 0);
  expect(drop).not.toHaveBeenCalled();
  expect(hook.result.current.moving.current).toBe(false);
  expect(hook.result.current.target).toBeNull();
});

test("the window losing focus ends the drag without dropping", async () => {
  const { hook, handle, folder, drop } = setup();
  await down(handle("a"));
  await move(folder("f"), 60, 60);
  await act(() => {
    window.dispatchEvent(new Event("blur"));
  });
  expect(drop).not.toHaveBeenCalled();
  expect(hook.result.current.moving.current).toBe(false);
});

test("only the left button on an icon or name starts a drag", async () => {
  const start = mock((id) => [id]);
  const { area, handle } = setup({ start });
  await down(handle("a"), { button: 2 });
  await move(area, 90, 90);
  await up(area);
  // Pressed outside a drag handle, as on an item's empty part.
  await down(area.querySelector('[data-item-id="c"]'));
  await move(area, 90, 90);
  await up(area);
  expect(start).not.toHaveBeenCalled();
});

describe("the preview", () => {
  test("stacks the thumbnails of the selected items with their count", async () => {
    const { handle } = setup();
    await down(handle("a"));
    expect(preview().textContent).toBe("2");
    const copies = [...preview().querySelectorAll("img")].map((img) =>
      img.getAttribute("src"),
    );
    expect(copies.toSorted()).toEqual(["a.webp", "b.webp"]);
  });

  test("shows only the pressed item when it isn't selected", async () => {
    const { handle } = setup();
    await down(handle("c"));
    expect(preview().textContent).toBe("");
    const copies = [...preview().querySelectorAll("img")].map((img) =>
      img.getAttribute("src"),
    );
    expect(copies).toEqual(["c.webp"]);
  });
});

test("no text is selected while dragging", async () => {
  const { area, handle } = setup();
  await down(handle("a"));
  await move(area, 60, 60);
  expect(
    document.dispatchEvent(new Event("selectstart", { cancelable: true })),
  ).toBe(false);
  await up(area);
  expect(
    document.dispatchEvent(new Event("selectstart", { cancelable: true })),
  ).toBe(true);
});

test("after a drag, only the very next click is swallowed", async () => {
  const clicks = mock();
  const button = document.createElement("button");
  button.addEventListener("click", clicks);
  document.body.append(button);
  added.push(button);

  swallowNextClick();
  expect(fireEvent.click(button)).toBe(false);
  fireEvent.click(button);
  expect(clicks).toHaveBeenCalledTimes(1);

  // When no click comes right away, a later one isn't swallowed.
  swallowNextClick();
  await tick();
  fireEvent.click(button);
  expect(clicks).toHaveBeenCalledTimes(2);
});

test("text selection is blocked until the signal aborts", () => {
  const selecting = new AbortController();
  blockTextSelection(selecting.signal);
  const select = () =>
    document.dispatchEvent(new Event("selectstart", { cancelable: true }));
  expect(select()).toBe(false);
  selecting.abort();
  expect(select()).toBe(true);
});
