import { act, fireEvent, screen } from "@testing-library/react";
import { settle } from "./react";

/** Right-clicks `element` and returns the context menu that opens. */
export async function openContextMenu(element) {
  await act(async () => fireEvent.contextMenu(element));
  await settle();
  return screen.getByRole("menu");
}

/** The labels of a menu's items, in order. */
export const menuItems = (menu) =>
  [...menu.querySelectorAll('[role^="menuitem"]')].map((item) =>
    item.textContent.trim(),
  );
