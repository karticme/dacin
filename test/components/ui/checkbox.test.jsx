import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Checkbox } from "@/components/ui/checkbox";
import { click } from "../../helpers/react";

const box = (name) => screen.getByRole("checkbox", { name });

test("a checkbox starts unticked with its slot and no tick shown", () => {
  render(<Checkbox aria-label="Hidden files" />);
  const checkbox = box("Hidden files");
  expect(checkbox.dataset.slot).toBe("checkbox");
  expect(checkbox.getAttribute("aria-checked")).toBe("false");
  expect(checkbox.querySelector('[data-slot="checkbox-indicator"]')).toBeNull();
});

test("clicking ticks and unticks it, and shows the tick", async () => {
  const changes = [];
  render(
    <Checkbox
      aria-label="Hidden files"
      onCheckedChange={(checked) => changes.push(checked)}
    />,
  );
  await click(box("Hidden files"));
  expect(box("Hidden files").getAttribute("aria-checked")).toBe("true");
  const indicator = box("Hidden files").querySelector(
    '[data-slot="checkbox-indicator"]',
  );
  expect(indicator.querySelector("path").getAttribute("d")).toBe(
    "M5.252 12.7 10.2 18.63 18.748 5.37",
  );
  await click(box("Hidden files"));
  expect(box("Hidden files").getAttribute("aria-checked")).toBe("false");
  expect(changes).toEqual([true, false]);
});

test("space toggles a focused checkbox", async () => {
  render(<Checkbox aria-label="Hidden files" />);
  const checkbox = box("Hidden files");
  await act(async () => {
    checkbox.focus();
    fireEvent.keyDown(checkbox, { key: " " });
    fireEvent.keyUp(checkbox, { key: " " });
  });
  expect(checkbox.getAttribute("aria-checked")).toBe("true");
});

test("a controlled checkbox only changes when its owner says so", async () => {
  const changes = [];
  const { rerender } = render(
    <Checkbox
      aria-label="Sync"
      checked={false}
      onCheckedChange={(checked) => changes.push(checked)}
    />,
  );
  await click(box("Sync"));
  expect(changes).toEqual([true]);
  expect(box("Sync").getAttribute("aria-checked")).toBe("false");
  rerender(<Checkbox aria-label="Sync" checked onCheckedChange={() => {}} />);
  expect(box("Sync").getAttribute("aria-checked")).toBe("true");
});

test("an indeterminate checkbox is mixed and shows a dash", () => {
  render(<Checkbox aria-label="All" indeterminate />);
  const checkbox = box("All");
  expect(checkbox.getAttribute("aria-checked")).toBe("mixed");
  expect(checkbox.querySelector("path").getAttribute("d")).toBe(
    "M5.252 12h13.496",
  );
});

test("a disabled checkbox can't be ticked", async () => {
  render(<Checkbox aria-label="Locked" disabled />);
  await click(box("Locked"));
  expect(box("Locked").getAttribute("aria-checked")).toBe("false");
  expect(box("Locked").hasAttribute("data-disabled")).toBe(true);
});

test("className is merged into the box", () => {
  render(<Checkbox aria-label="Big" className="size-6 rounded-full" />);
  const classes = box("Big").className.split(" ");
  expect(classes).toContain("size-6");
  expect(classes).toContain("rounded-full");
  expect(classes).not.toContain("rounded-sm");
});
