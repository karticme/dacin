import { expect, test } from "bun:test";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import {
  Select,
  SelectButton,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectLabel,
  SelectPopup,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { click, pick, settle } from "../../helpers/react";

const sizes = { s: "Small", m: "Medium", l: "Large" };

function Size({ triggerProps, ...props }) {
  return (
    <Select items={sizes} {...props}>
      <SelectLabel>Icon size</SelectLabel>
      <SelectTrigger {...triggerProps}>
        <SelectValue placeholder="Pick a size" />
      </SelectTrigger>
      <SelectPopup>
        <SelectGroup>
          <SelectGroupLabel>Sizes</SelectGroupLabel>
          <SelectItem value="s">Small</SelectItem>
          <SelectItem value="m">Medium</SelectItem>
          <SelectSeparator />
          <SelectItem value="l" disabled>
            Large
          </SelectItem>
        </SelectGroup>
      </SelectPopup>
    </Select>
  );
}

const trigger = () => screen.getByRole("combobox", { name: "Icon size" });

test("shows the placeholder until something is picked", () => {
  render(<Size />);
  expect(trigger().dataset.slot).toBe("select-trigger");
  expect(trigger().textContent).toBe("Pick a size");
});

test("picking an option shows its label and reports its value", async () => {
  const picked = [];
  render(<Size onValueChange={(value) => picked.push(value)} />);
  await pick(trigger(), "Medium");
  expect(picked).toEqual(["m"]);
  expect(trigger().textContent).toBe("Medium");
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("the open list shows its groups, a check on the chosen option, and disabled options", async () => {
  render(<Size defaultValue="s" />);
  await click(trigger());
  const list = screen.getByRole("listbox");
  expect(within(list).getByRole("group", { name: "Sizes" })).toBeTruthy();
  expect(list.querySelector("[data-slot=select-separator]")).not.toBeNull();
  const small = screen.getByRole("option", { name: "Small" });
  expect(small.getAttribute("aria-selected")).toBe("true");
  expect(small.querySelector("svg")).not.toBeNull();
  expect(
    screen.getByRole("option", { name: "Large" }).getAttribute("aria-disabled"),
  ).toBe("true");
});

test("Escape closes the list without changing the value", async () => {
  const picked = [];
  render(<Size defaultValue="s" onValueChange={(v) => picked.push(v)} />);
  await click(trigger());
  await act(async () =>
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" }),
  );
  await settle();
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(trigger().textContent).toBe("Small");
  expect(picked).toEqual([]);
});

test("a controlled select only shows the value it is given", async () => {
  const picked = [];
  const { rerender } = render(
    <Size value="s" onValueChange={(v) => picked.push(v)} />,
  );
  await pick(trigger(), "Medium");
  expect(picked).toEqual(["m"]);
  expect(trigger().textContent).toBe("Small");
  rerender(<Size value="m" onValueChange={(v) => picked.push(v)} />);
  expect(trigger().textContent).toBe("Medium");
});

test("the trigger size changes its height, and className is merged", () => {
  render(<Size triggerProps={{ size: "lg", className: "w-40" }} />);
  expect(trigger().classList.contains("min-h-10")).toBe(true);
  expect(trigger().classList.contains("w-40")).toBe(true);
});

test("a select button looks like the trigger and wraps its text", () => {
  render(
    <SelectButton size="sm" className="w-32">
      Choose
    </SelectButton>,
  );
  const button = screen.getByRole("button", { name: "Choose" });
  expect(button.dataset.slot).toBe("select-button");
  expect(button.getAttribute("type")).toBe("button");
  expect(button.classList.contains("min-h-8")).toBe(true);
  expect(button.classList.contains("w-32")).toBe(true);
});
