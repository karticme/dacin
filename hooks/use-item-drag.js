"use client";
import { useEffect, useRef, useState } from "react";
import { flightTransform } from "@/lib/selection";
import { isMac } from "@/lib/utils";

// How far the pointer moves before a press becomes a drag, so clicks stay clicks.
export const DRAG_DISTANCE = 5;

// The click that ends a drag must not select anything or clear the selection.
export function swallowNextClick() {
  const swallow = (event) => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", swallow, true));
}

// No text gets selected until `signal` aborts. WebKit starts selecting what a drag passes over
// outside the items (the sidebar, the path bar) even when it began on unselectable items.
export function blockTextSelection(signal) {
  document.addEventListener("selectstart", (event) => event.preventDefault(), {
    signal,
  });
}

// The preview stacks this many thumbnails, each this many pixels up and left of the one before.
const STACK = 3;
const STACK_STEP = 8;
// Thumbnails shown smaller than this (a list row's icon) are grown to it, about what grid view shows
// in the smallest window.
const PREVIEW_SIZE = 70;
// How thumbnails gather under the pointer, or fly back when nothing is dropped.
const FLIGHT = { duration: 250, easing: "cubic-bezier(0.2, 0, 0, 1)" };

const thumbnailOf = (item) => item.querySelector("img");
const onScreen = (rect, view) =>
  rect.bottom > view.top &&
  rect.top < view.bottom &&
  rect.right > view.left &&
  rect.left < view.right;

// Fills `preview` with copies of the thumbnails of the items that would move: the pressed one, and
// the other selected ones if it is selected (as `start` decides), with their count. Every one on
// screen gets a card that flies in from its thumbnail; the first make the stack, the rest merge
// into its front. Returns where the preview starts (on the pressed item's thumbnail, grown around
// its centre if small) and its parts.
function fillPreview(preview, pressed, area) {
  const view = area.getBoundingClientRect();
  const others =
    pressed.dataset.selected === "true"
      ? [...area.querySelectorAll('[data-selected="true"]')].filter(
          (item) => item !== pressed,
        )
      : [];
  const rects = new Map(
    [pressed, ...others].map((item) => [
      item,
      thumbnailOf(item).getBoundingClientRect(),
    ]),
  );
  const seen = [];
  const unseen = [];
  for (const item of others)
    (onScreen(rects.get(item), view) ? seen : unseen).push(item);
  const flying = [pressed, ...seen];
  // Those on screen first, so the stack is made of thumbnails seen flying in.
  const stacked = [...flying, ...unseen].slice(0, STACK);

  const shown = rects.get(pressed);
  const scale = Math.max(PREVIEW_SIZE / Math.max(shown.width, shown.height), 1);
  const box = {
    left: shown.left - (shown.width * (scale - 1)) / 2,
    top: shown.top - (shown.height * (scale - 1)) / 2,
    width: shown.width * scale,
    height: shown.height * scale,
  };
  const cards = [
    ...flying,
    ...stacked.filter((item) => !flying.includes(item)),
  ].map((item) => {
    const slot = stacked.indexOf(item);
    const copy = thumbnailOf(item).cloneNode();
    Object.assign(copy.style, { width: "100%", height: "100%" });
    const card = document.createElement("div");
    card.className = "absolute inset-0 origin-top-left transition-none";
    const step = -STACK_STEP * Math.max(slot, 0);
    card.style.transform = `translate(${step}px, ${step}px)`;
    if (slot < 0) card.style.opacity = "0";
    card.append(copy);
    return {
      card,
      item,
      slot,
      from: flying.includes(item) ? rects.get(item) : null,
    };
  });
  const stack = document.createElement("div");
  stack.className = "relative";
  Object.assign(stack.style, {
    width: `${box.width}px`,
    height: `${box.height}px`,
  });
  // The cards that merge go behind, then the stack from its back.
  stack.append(
    ...cards.filter(({ slot }) => slot < 0).map(({ card }) => card),
    ...cards
      .filter(({ slot }) => slot >= 0)
      .sort((a, b) => b.slot - a.slot)
      .map(({ card }) => card),
  );
  let count = null;
  if (others.length > 0) {
    // On the thumbnail's top-right corner.
    count = document.createElement("div");
    count.className =
      "absolute -translate-x-1/2 -translate-y-1/2 flex h-6 min-w-6 items-center justify-center rounded-full bg-info px-2 text-xs font-medium text-white";
    Object.assign(count.style, { left: `${box.width}px`, top: "0px" });
    count.textContent = others.length + 1;
  }
  preview.replaceChildren(...[stack, count].filter(Boolean));
  return { box, cards, stack, count };
}

// Flies each card in from its thumbnail to its place in the stack, which is at `at`; stacked cards
// whose item is off screen fade in.
function gather(cards, box, at) {
  for (const { card, from, slot } of cards) {
    const to = { transform: card.style.transform, opacity: slot < 0 ? 0 : 1 };
    const start = from
      ? { transform: flightTransform(from, box, at), opacity: 1 }
      : { transform: to.transform, opacity: 0 };
    card.animate([start, to], FLIGHT);
  }
}

// Flies each card back from wherever it is onto its item's thumbnail; those whose item is now off
// `view` fade out. Resolves when they land.
function flyBack({ box, cards, count }, at, view) {
  count?.animate([{ opacity: 1 }, { opacity: 0 }], {
    ...FLIGHT,
    fill: "forwards",
  });
  return Promise.all(
    cards.map(({ card, item }) => {
      const now = getComputedStyle(card);
      const from = { transform: now.transform, opacity: now.opacity };
      for (const flight of card.getAnimations()) flight.cancel();
      const rect = item.isConnected
        ? thumbnailOf(item).getBoundingClientRect()
        : null;
      const to =
        rect && onScreen(rect, view)
          ? { transform: flightTransform(rect, box, at), opacity: "1" }
          : { transform: from.transform, opacity: "0" };
      Object.assign(card.style, to);
      return card.animate([from, to], FLIGHT).finished;
    }),
  );
}

/**
 * Drags items onto folders, with pointer events so it works the same in every webview. Items need
 * `data-item-id` and are picked up by a part marked `data-drag-handle` (their icon or name, as in
 * Finder); places to drop on need `data-drop-folder` with a folder id ("" for the top level).
 * Under the pointer, where the item was grabbed, goes a stack of the moved items' thumbnails with
 * their count; the selected ones on screen fly into it, and fly back when nothing is dropped.
 * @param {Object} options
 * @param {(itemId: string) => Array} options.start - The items that move when this one is dragged
 * @param {(items: Array, folderId: string) => boolean} options.canDrop
 * @param {(items: Array, folderId: string) => void} options.drop
 * @returns {{moving: {current: boolean}, target: ?string, onPointerDown: Function}}
 *   `moving.current` is true while items are dragged; `target` is the folder they would drop into.
 */
export function useItemDrag({ start, canDrop, drop }) {
  const [target, setTarget] = useState(null);
  const moving = useRef(false);
  const previewRef = useRef(null);
  // Always on body: filled on a press and only shown or hidden while dragging. Adding anything to
  // the page makes the browser check its many `:has()` rules again (5–15 ms with 3,000 items),
  // which would stall the drag's first frame. No transition, or the global one eases it 150 ms
  // behind the pointer; shown with opacity, which the copies don't inherit and so don't ease.
  useEffect(() => {
    const preview = document.createElement("div");
    preview.className =
      "opacity-0 fixed top-0 left-0 z-50 pointer-events-none transition-none";
    preview.inert = true;
    document.body.append(preview);
    previewRef.current = preview;
    return () => preview.remove();
  }, []);

  const onPointerDown = (event) => {
    const pressed = event.target
      .closest("[data-drag-handle]")
      ?.closest("[data-item-id]");
    // Control-click is a right click on macOS.
    if (!pressed || event.button !== 0 || (isMac && event.ctrlKey)) return;
    const { clientX: startX, clientY: startY } = event;
    const area = event.currentTarget;
    const preview = previewRef.current;
    // Replaces a drag that is still flying back.
    preview.style.opacity = "";
    const parts = fillPreview(preview, pressed, area);
    const { box } = parts;
    let at = null;
    let items = null;
    let over = null;
    let cancelled = false;

    const stop = (dropped) => {
      moving.current = false;
      over = null;
      setTarget(null);
      if (dropped) {
        preview.style.opacity = "";
        return;
      }
      flyBack(parts, at, area.getBoundingClientRect()).then(() => {
        // Unless another press has filled it since.
        if (parts.stack.isConnected) preview.style.opacity = "";
      });
    };
    const listening = new AbortController();
    const end = (event) => {
      listening.abort();
      if (!items) return;
      const dropped = event.type === "pointerup" && over !== null;
      if (dropped) drop(items, over);
      if (!cancelled) stop(dropped);
      swallowNextClick();
    };
    // Moves the preview directly: a React render would show it a frame or more late.
    const move = (event) => {
      // The release was missed (the app lost focus mid-drag): nothing is dropped.
      if (!(event.buttons & 1)) return end(event);
      if (cancelled) return;
      const { clientX: x, clientY: y } = event;
      const starting = !items;
      if (starting) {
        if (Math.hypot(x - startX, y - startY) < DRAG_DISTANCE) return;
        items = start(pressed.dataset.itemId);
        moving.current = true;
      }
      at = { left: box.left + x - startX, top: box.top + y - startY };
      preview.style.translate = `${at.left}px ${at.top}px`;
      if (starting) {
        preview.style.opacity = "1";
        gather(parts.cards, box, at);
      }
      // What the browser found under the pointer, past the preview: asking again with
      // `elementFromPoint` costs 3–16 ms a move once the preview has moved.
      const place = event.target.closest?.("[data-drop-folder]");
      const folderId = place?.dataset.dropFolder;
      const next = place && canDrop(items, folderId) ? folderId : null;
      if (next !== over) {
        over = next;
        setTarget(next);
      }
    };
    // Ends the drag but waits for the release, so its click is swallowed too.
    const cancel = (event) => {
      if (event.key !== "Escape" || !items || cancelled) return;
      event.stopPropagation();
      cancelled = true;
      stop(false);
    };
    const { signal } = listening;
    blockTextSelection(signal);
    window.addEventListener("pointermove", move, { signal });
    window.addEventListener("pointerup", end, { signal });
    window.addEventListener("pointercancel", end, { signal });
    window.addEventListener("blur", end, { signal });
    window.addEventListener("keydown", cancel, { capture: true, signal });
  };

  return { moving, target, onPointerDown };
}
