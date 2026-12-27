import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Radio, RadioGroup } from "@/components/ui/radio-group";
import { click, settle } from "../../helpers/react";

function Theme(props) {
  return (
    <RadioGroup aria-label="Theme" {...props}>
      <label>
        <Radio value="light" /> Light
      </label>
      <label>
        <Radio value="dark" /> Dark
      </label>
    </RadioGroup>
  );
}

const radio = (name) => screen.getByRole("radio", { name });

test("checks the clicked option and unchecks the other", async () => {
  const changes = [];
  render(<Theme defaultValue="light" onValueChange={(v) => changes.push(v)} />);
  const group = screen.getByRole("radiogroup", { name: "Theme" });
  expect(group.dataset.slot).toBe("radio-group");
  expect(radio("Light").getAttribute("aria-checked")).toBe("true");
  await click(radio("Dark"));
  expect(changes).toEqual(["dark"]);
  expect(radio("Dark").getAttribute("aria-checked")).toBe("true");
  expect(radio("Light").getAttribute("aria-checked")).toBe("false");
  expect(
    radio("Dark").querySelector("[data-slot=radio-indicator]"),
  ).not.toBeNull();
});

test("arrow keys move the choice", async () => {
  render(<Theme defaultValue="light" />);
  act(() => radio("Light").focus());
  await act(async () =>
    fireEvent.keyDown(radio("Light"), { key: "ArrowDown" }),
  );
  await settle();
  expect(document.activeElement).toBe(radio("Dark"));
  expect(radio("Dark").getAttribute("aria-checked")).toBe("true");
});

test("a disabled group can't be changed", async () => {
  render(<Theme defaultValue="light" disabled className="gap-1" />);
  expect(screen.getByRole("radiogroup").classList.contains("gap-1")).toBe(true);
  await click(radio("Dark"));
  expect(radio("Light").getAttribute("aria-checked")).toBe("true");
});
