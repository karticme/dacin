"use client";
import { useEffect, useRef } from "react";
import {
  DRAG_DISTANCE,
  blockTextSelection,
  swallowNextClick,
} from "@/hooks/use-item-drag";
import { autoScrollStep, rectSelection } from "@/lib/selection";
import { isMac } from "@/lib/utils";

/**
 * Selects the items under a rectangle dragged in a scrolling area, like in Finder. It starts
 * anywhere in the area except on `data-drag-handle` (that moves items); items need `data-item-id`.
 * With Command (Ctrl outside macOS) or Shift the items are added to `base`; Escape puts `base` back.
 * The area scrolls when the pointer nears its top or bottom edge.
 * @param {Object} options
 * @param {Array} options.items - The shown items; when they change mid-drag the rectangle measures them again
 * @param {{ids: string[], anchor: string|null}} options.base - The selection when the drag starts
 * @param {(selection: {ids: string[], anchor: string|null}) => void} options.select
 * @returns {{selecting: {current: boolean}, onPointerDown: Function}} `selecting.current` is true
 *   while the rectangle is out.
 */
export function useRectSelect({ items, base, select }) {
  const selecting = useRef(false);
  const remeasure = useRef(null);
  const boxRef = useRef(null);
  // On body and only shown or hidden while dragging: adding or removing it, there or next to the
  // items, makes the browser lay out the whole page again (about 15 ms with 3,000 items). No
  // transition, or the global one eases it 150 ms behind the pointer.
  useEffect(() => {
    const box = document.createElement("div");
    box.className =
      "invisible fixed z-20 pointer-events-none transition-none rounded-sm border border-info/50 bg-info/10";
    document.body.append(box);
    boxRef.current = box;
    return () => box.remove();
  }, []);
  useEffect(() => {
    remeasure.current?.();
  }, [items]);

  const onPointerDown = (event) => {
    const area = event.currentTarget;
    const { target, clientX: startX, clientY: startY } = event;
    // Control-click is a right click on macOS. Presses in the item menus reach here through React
    // but happen outside the area.
    if (event.button !== 0 || (isMac && event.ctrlKey)) return;
    if (!area.contains(target) || target.closest("[data-drag-handle]")) return;
    const bounds = area.getBoundingClientRect();
    const view = {
      left: bounds.left + area.clientLeft,
      top: bounds.top + area.clientTop,
    };
    view.right = view.left + area.clientWidth;
    view.bottom = view.top + area.clientHeight;
    // Not on the scrollbars.
    if (startX >= view.right || startY >= view.bottom) return;

    const kept = event.shiftKey || (isMac ? event.metaKey : event.ctrlKey);
    const start = base;
    let { scrollWidth, scrollHeight } = area;
    // Kept inside the content, so the box never makes the area scroll further.
    const toContent = (x, y) => ({
      x: Math.min(Math.max(x - view.left + area.scrollLeft, 0), scrollWidth),
      y: Math.min(Math.max(y - view.top + area.scrollTop, 0), scrollHeight),
    });
    const from = toContent(startX, startY);
    let pointer = { x: startX, y: startY };
    const box = boxRef.current;
    let boxes = null;
    let started = false;
    let frame = 0;
    let shown = "";
    let chosen = "";
    let cancelled = false;

    const measure = () => {
      scrollWidth = area.scrollWidth;
      scrollHeight = area.scrollHeight;
      const dx = area.scrollLeft - view.left;
      const dy = area.scrollTop - view.top;
      boxes = [...area.querySelectorAll("[data-item-id]")].map((item) => {
        const r = item.getBoundingClientRect();
        return {
          id: item.dataset.itemId,
          left: r.left + dx,
          top: r.top + dy,
          right: r.right + dx,
          bottom: r.bottom + dy,
        };
      });
    };
    // On the press, so the rectangle shows on its first move without a pause.
    measure();
    remeasure.current = () => {
      measure();
      if (started && !cancelled) draw();
    };
    // Sets the box's style directly: a React render would show it a frame or more late.
    const draw = () => {
      const to = toContent(pointer.x, pointer.y);
      // Back on screen, without the part scrolled out of the area.
      const x = view.left - area.scrollLeft;
      const y = view.top - area.scrollTop;
      const left = Math.max(Math.min(from.x, to.x) + x, view.left);
      const top = Math.max(Math.min(from.y, to.y) + y, view.top);
      const right = Math.min(Math.max(from.x, to.x) + x, view.right);
      const bottom = Math.min(Math.max(from.y, to.y) + y, view.bottom);
      const place = `${left},${top},${right},${bottom}`;
      if (place !== shown) {
        shown = place;
        Object.assign(box.style, {
          left: `${left}px`,
          top: `${top}px`,
          width: `${Math.max(right - left, 0)}px`,
          height: `${Math.max(bottom - top, 0)}px`,
        });
      }
      const selection = rectSelection(boxes, from, to, kept ? start : null);
      if (selection.ids.join() !== chosen) {
        chosen = selection.ids.join();
        select(selection);
      }
    };
    // Every frame while dragging: scroll near the edges and follow any scrolling.
    const follow = () => {
      area.scrollTop += autoScrollStep(pointer.y, view.top, view.bottom);
      draw();
      frame = requestAnimationFrame(follow);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      box.style.visibility = "";
      selecting.current = false;
    };

    const listening = new AbortController();
    const end = () => {
      listening.abort();
      remeasure.current = null;
      if (!started) return;
      if (!cancelled) stop();
      // The click that ends the drag must not select an item or clear the selection.
      swallowNextClick();
    };
    const move = (event) => {
      // The release was missed (the app lost focus mid-drag): end where the button was last held.
      if (!(event.buttons & 1)) return end();
      if (cancelled) return;
      pointer = { x: event.clientX, y: event.clientY };
      if (!started) {
        if (Math.hypot(pointer.x - startX, pointer.y - startY) < DRAG_DISTANCE)
          return;
        started = true;
        box.style.visibility = "visible";
        selecting.current = true;
        frame = requestAnimationFrame(follow);
      }
      draw();
    };
    const cancel = (event) => {
      if (event.key !== "Escape" || !started || cancelled) return;
      event.stopPropagation();
      cancelled = true;
      stop();
      select(start);
    };
    const { signal } = listening;
    blockTextSelection(signal);
    window.addEventListener("pointermove", move, { signal });
    window.addEventListener("pointerup", end, { signal });
    window.addEventListener("pointercancel", end, { signal });
    window.addEventListener("blur", end, { signal });
    window.addEventListener("keydown", cancel, { capture: true, signal });
  };

  return { selecting, onPointerDown };
}
