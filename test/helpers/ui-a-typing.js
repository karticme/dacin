import { act, fireEvent } from "@testing-library/react";
import { settle } from "./react";

/**
 * Types `value` into a Base UI combobox or autocomplete input as a keyboard does. Base UI opens
 * the list only for input events that carry an `inputType`, which `fireEvent.change` lacks.
 */
export async function typeText(input, value) {
  await act(async () => {
    fireEvent.input(input, { target: { value }, inputType: "insertText" });
  });
  await settle();
}

/** Presses an option with the full pointer sequence, as Base UI lists expect. */
export async function choose(option) {
  await act(async () => {
    fireEvent.pointerDown(option);
    fireEvent.mouseDown(option);
    fireEvent.pointerUp(option);
    fireEvent.mouseUp(option);
    fireEvent.click(option);
  });
  await settle();
}

/** Sends one key press to the focused element. */
export const press = (key) =>
  act(async () => {
    fireEvent.keyDown(document.activeElement, { key });
  });
