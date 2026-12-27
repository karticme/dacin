import { expect, spyOn, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
  NumberFieldScrubArea,
} from "@/components/ui/number-field";
import { click, settle } from "../../helpers/react";

function Copies(props) {
  return (
    <NumberField locale="en-US" {...props}>
      <NumberFieldScrubArea label="Copies" />
      <NumberFieldGroup>
        <NumberFieldDecrement />
        <NumberFieldInput />
        <NumberFieldIncrement />
      </NumberFieldGroup>
    </NumberField>
  );
}

const input = () => screen.getByLabelText("Copies");
const increase = () => screen.getByRole("button", { name: "Increase" });
const decrease = () => screen.getByRole("button", { name: "Decrease" });

const key = async (k) => {
  await act(async () => fireEvent.keyDown(input(), { key: k }));
  await settle();
};

test("the scrub label names the input", () => {
  render(<Copies defaultValue={2} />);
  expect(input().dataset.slot).toBe("number-field-input");
  expect(input().value).toBe("2");
});

test("the buttons step the value up and down", async () => {
  const changes = [];
  render(<Copies defaultValue={2} onValueChange={(v) => changes.push(v)} />);
  await click(increase());
  expect(input().value).toBe("3");
  await click(decrease());
  await click(decrease());
  expect(input().value).toBe("1");
  expect(changes).toEqual([3, 2, 1]);
});

test("arrow keys step the value and stop at the limits", async () => {
  render(<Copies defaultValue={9} min={0} max={10} />);
  act(() => input().focus());
  await key("ArrowUp");
  expect(input().value).toBe("10");
  await key("ArrowUp");
  expect(input().value).toBe("10");
  expect(increase().disabled).toBe(true);
});

test("a typed number is kept once the input loses focus", async () => {
  const changes = [];
  render(<Copies onValueChange={(v) => changes.push(v)} />);
  act(() => input().focus());
  await act(async () => fireEvent.change(input(), { target: { value: "42" } }));
  await act(async () => fireEvent.blur(input()));
  await settle();
  expect(input().value).toBe("42");
  expect(changes.at(-1)).toBe(42);
});

test("the size reaches the field so its parts can resize", () => {
  const { container } = render(<Copies size="sm" className="w-24" />);
  const field = container.querySelector("[data-slot=number-field]");
  expect(field.dataset.size).toBe("sm");
  expect(field.classList.contains("w-24")).toBe(true);
});

test("the scrub area refuses to render outside a number field", () => {
  // React logs the thrown error; keep the test output clean.
  const quiet = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(() => render(<NumberFieldScrubArea label="Copies" />)).toThrow(
      "NumberFieldScrubArea must be used within a NumberField",
    );
  } finally {
    quiet.mockRestore();
  }
});
