import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  OTPField,
  OTPFieldInput,
  OTPFieldSeparator,
} from "@/components/ui/otp-field";
import { settle } from "../../helpers/react";

// Base UI names the first slot from the field's label and the others from aria-label.
function Code(props) {
  return (
    <>
      <label htmlFor="code">Code</label>
      <OTPField id="code" length={4} {...props}>
        <OTPFieldInput />
        <OTPFieldInput aria-label="Digit 2" />
        <OTPFieldSeparator />
        <OTPFieldInput aria-label="Digit 3" />
        <OTPFieldInput aria-label="Digit 4" />
      </OTPField>
    </>
  );
}

const slots = () => [
  screen.getByRole("textbox", { name: "Code" }),
  ...[2, 3, 4].map((n) => screen.getByRole("textbox", { name: `Digit ${n}` })),
];

const typeInto = async (input, text) => {
  await act(async () => {
    input.focus();
    fireEvent.input(input, { target: { value: text } });
  });
  await settle();
};

test("renders one input per slot with a separator between groups", () => {
  const { container } = render(<Code />);
  expect(container.querySelector("[data-slot=otp-field]").dataset.size).toBe(
    "default",
  );
  expect(slots().every((s) => s.dataset.slot === "otp-field-input")).toBe(true);
  expect(slots()[0].getAttribute("spellcheck")).toBe("false");
  expect(screen.getByRole("separator").dataset.orientation).toBe("horizontal");
});

test("typing a digit fills the slot and moves to the next one", async () => {
  const changes = [];
  render(<Code onValueChange={(v) => changes.push(v)} />);
  await typeInto(slots()[0], "7");
  expect(changes).toEqual(["7"]);
  expect(slots()[0].value).toBe("7");
  expect(document.activeElement).toBe(slots()[1]);
});

test("filling every slot completes the code", async () => {
  const completed = [];
  render(<Code onValueComplete={(v) => completed.push(v)} />);
  for (const [i, digit] of ["1", "2", "3", "4"].entries()) {
    await typeInto(slots()[i], digit);
  }
  expect(completed).toEqual(["1234"]);
});

test("letters are refused in a numeric code", async () => {
  const changes = [];
  render(<Code onValueChange={(v) => changes.push(v)} />);
  await typeInto(slots()[0], "a");
  expect(changes).toEqual([]);
  expect(slots()[0].value).toBe("");
});

test("a default value spreads across the slots", () => {
  const { container } = render(<Code defaultValue="42" size="lg" />);
  expect(container.querySelector("[data-slot=otp-field]").dataset.size).toBe(
    "lg",
  );
  expect(slots().map((s) => s.value)).toEqual(["4", "2", "", ""]);
});
