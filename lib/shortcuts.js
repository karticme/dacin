import { isMac } from "@/lib/utils";

const PLAIN = {
  arrowup: "move",
  arrowdown: "move",
  arrowleft: "move",
  arrowright: "move",
  enter: "open",
  escape: "deselect",
  d: "theme",
};

const WITH_MOD = {
  r: "rename",
  d: "download",
  backspace: "delete",
  k: "search",
  arrowup: "parent",
};

/**
 * The shortcut a keydown event stands for. components/models/shortcuts.jsx lists them.
 * @param {KeyboardEvent} event
 * @param {boolean} [mac] - Whether the main modifier is Command instead of Ctrl
 * @returns {string|null}
 */
export function getShortcut(event, mac = isMac) {
  const { altKey, ctrlKey, metaKey, shiftKey } = event;
  const key = event.key?.toLowerCase();
  // Safari reports 229 instead of `isComposing` for the key that confirms composed text.
  if (altKey || event.isComposing || event.keyCode === 229) return null;
  if (shiftKey) {
    const isHelp = ctrlKey && !metaKey && (key === "/" || key === "?");
    return isHelp ? "help" : null;
  }
  if (!ctrlKey && !metaKey) return PLAIN[key] ?? null;
  return (mac ? !ctrlKey : !metaKey) ? (WITH_MOD[key] ?? null) : null;
}

/**
 * Where an arrow key leads from the item at `index` (-1 when none is selected).
 * @param {number} index
 * @param {string} key
 * @param {number} count
 * @param {number} columns
 * @returns {number} the same index when there is nothing in that direction
 */
export function getNextIndex(index, key, count, columns) {
  if (index < 0) return 0;
  const step = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -columns,
    ArrowDown: columns,
  }[key];
  const next = index + step;
  if (next >= 0 && next < count) return next;
  const rowOf = (i) => Math.floor(i / columns);
  const lastRowIsShorter =
    key === "ArrowDown" && rowOf(index) < rowOf(count - 1);
  return lastRowIsShorter ? count - 1 : index;
}
