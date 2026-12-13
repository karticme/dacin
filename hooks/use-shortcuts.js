"use client";
import { useEffect, useEffectEvent } from "react";
import { getShortcut } from "@/lib/shortcuts";

// Not every popup: an open tooltip must not block the shortcuts.
const OPEN_POPUP =
  ':is([role="dialog"], [role="alertdialog"], [role="menu"], [data-slot="select-popup"])[data-open]';
const WORKS_WHILE_TYPING = ["help", "search", "rename", "download"];

// Read when focus arrives: by the first key press, a clicked button counts as focus-visible too.
let focusedByKeyboard = false;

// Whether the key belongs to an open popup, a text field or a focused control instead.
function isTaken(event, shortcut) {
  if (document.querySelector(OPEN_POPUP)) return true;
  if (event.target.closest?.("input, textarea, select")) {
    // Up and Down do nothing in a one-line field, so they lead from the search to its results.
    const leavesField =
      shortcut === "move" && ["ArrowUp", "ArrowDown"].includes(event.key);
    return !leavesField && !WORKS_WHILE_TYPING.includes(shortcut);
  }
  return (
    (shortcut === "move" || shortcut === "open") &&
    focusedByKeyboard &&
    Boolean(event.target.closest?.("a, button"))
  );
}

/**
 * Runs `handlers[shortcut]` for the shortcuts in lib/shortcuts.js while the component is mounted.
 * A handler that returns false leaves the key to the browser.
 * @param {Object<string, (event: KeyboardEvent) => (void|false)>} handlers
 */
export function useShortcuts(handlers) {
  const onKeyDown = useEffectEvent((event) => {
    const shortcut = getShortcut(event);
    const handler = handlers[shortcut];
    if (!handler) return;

    const taken =
      isTaken(event, shortcut) || (event.repeat && shortcut !== "move");
    // On Windows, Ctrl+R would reload the window and lose sight of running transfers.
    if (taken && shortcut !== "rename") return;
    if (!taken && handler(event) === false) return;
    event.preventDefault();
    event.stopPropagation();
  });

  useEffect(() => {
    // Runs before popups see the key: an Esc that closes a dialog must not deselect as well.
    const listener = (event) => onKeyDown(event);
    const onFocus = (event) => {
      focusedByKeyboard = event.target.matches(":focus-visible");
    };
    window.addEventListener("keydown", listener, true);
    window.addEventListener("focusin", onFocus);
    return () => {
      window.removeEventListener("keydown", listener, true);
      window.removeEventListener("focusin", onFocus);
    };
  }, []);
}
