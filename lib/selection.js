/**
 * The selection after a click, like in Finder: `toggle` (Command, or Ctrl outside macOS) adds an
 * item or takes it away, `range` (Shift) selects everything from the item clicked before.
 * @param {{ids: string[], anchor: string|null}} selection - `anchor` is the item clicked last
 * @param {string} id - The item clicked now
 * @param {{toggle?: boolean, range?: boolean}} keys
 * @param {string[]} order - The ids of the shown items, in their order
 * @returns {{ids: string[], anchor: string}}
 */
export function nextSelection({ ids, anchor }, id, { toggle, range }, order) {
  const from = order.indexOf(anchor);
  if (range && from >= 0) {
    const to = order.indexOf(id);
    return {
      ids: order.slice(Math.min(from, to), Math.max(from, to) + 1),
      anchor,
    };
  }
  if (toggle) {
    const others = ids.filter((selected) => selected !== id);
    return {
      ids: others.length < ids.length ? others : [...ids, id],
      anchor: id,
    };
  }
  return { ids: [id], anchor: id };
}

/**
 * The selection while a rectangle is dragged over the items, like in Finder: the items it overlaps,
 * or with `base` (Command or Shift held) those added to it.
 * @param {{id: string, left: number, top: number, right: number, bottom: number}[]} boxes - The
 *   shown items, in their order
 * @param {{x: number, y: number}} from - Where the drag started
 * @param {{x: number, y: number}} to - Where the pointer is now
 * @param {{ids: string[], anchor: string|null}} [base] - The selection to add to
 * @returns {{ids: string[], anchor: string|null}}
 */
export function rectSelection(boxes, from, to, base) {
  const [left, right] = [Math.min(from.x, to.x), Math.max(from.x, to.x)];
  const [top, bottom] = [Math.min(from.y, to.y), Math.max(from.y, to.y)];
  const hit = boxes
    .filter(
      (b) =>
        b.left < right && b.right > left && b.top < bottom && b.bottom > top,
    )
    .map((b) => b.id);
  if (!base) return { ids: hit, anchor: hit[0] ?? null };
  const selected = new Set(base.ids);
  return {
    ids: [...base.ids, ...hit.filter((id) => !selected.has(id))],
    anchor: base.anchor ?? hit[0] ?? null,
  };
}

// How near the top or bottom edge the pointer must be to scroll, and the most pixels per frame.
const SCROLL_EDGE = 40;
const SCROLL_MAX = 24;

/**
 * How far the items area scrolls this frame while a rectangle is dragged: up near its top edge,
 * down near its bottom edge, faster the further in, and 0 elsewhere.
 * @param {number} y - The pointer
 * @param {number} top - The area's top edge on screen
 * @param {number} bottom - The area's bottom edge on screen
 * @returns {number} Pixels, negative for up
 */
export function autoScrollStep(y, top, bottom) {
  const up = top + SCROLL_EDGE - y;
  const down = y - (bottom - SCROLL_EDGE);
  const speed = (depth) => Math.min(Math.ceil(depth / 2), SCROLL_MAX);
  if (down > 0) return speed(down);
  return up > 0 ? -speed(up) : 0;
}

// The transform that lays a card of `size`, placed at `at` with `transform-origin: 0 0`, over
// `rect` on screen: scaled by the longer side, so it isn't stretched, and centre on centre.
export function flightTransform(rect, size, at) {
  const scale =
    Math.max(rect.width, rect.height) / Math.max(size.width, size.height);
  const x = rect.left + rect.width / 2 - at.left - (size.width * scale) / 2;
  const y = rect.top + rect.height / 2 - at.top - (size.height * scale) / 2;
  return `translate(${x}px, ${y}px) scale(${scale})`;
}
