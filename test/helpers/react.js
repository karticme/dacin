import { act, fireEvent, screen } from "@testing-library/react";

/** Lets effects, promises and timers of `ms` run. */
export const settle = (ms = 0) =>
  act(() => new Promise((resolve) => setTimeout(resolve, ms)));

export async function click(element) {
  await act(async () => fireEvent.click(element));
  await settle();
}

export const type = (input, value) =>
  act(async () => fireEvent.change(input, { target: { value } }));

// Base UI selects an option on the pointer sequence, not on a bare click.
export async function pick(trigger, name) {
  await click(trigger);
  const option = screen.getByRole("option", { name });
  await act(async () => {
    fireEvent.pointerDown(option);
    fireEvent.mouseDown(option);
    fireEvent.pointerUp(option);
    fireEvent.mouseUp(option);
    fireEvent.click(option);
  });
  await settle();
}
