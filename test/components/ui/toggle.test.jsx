import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { Toggle } from "@/components/ui/toggle";
import { click } from "../../helpers/react";

test("pressing it toggles its pressed state", async () => {
  const changes = [];
  render(<Toggle onPressedChange={(p) => changes.push(p)}>Bold</Toggle>);
  const bold = screen.getByRole("button", { name: "Bold" });
  expect(bold.dataset.slot).toBe("toggle");
  expect(bold.getAttribute("aria-pressed")).toBe("false");
  await click(bold);
  expect(bold.getAttribute("aria-pressed")).toBe("true");
  expect(bold.hasAttribute("data-pressed")).toBe(true);
  await click(bold);
  expect(changes).toEqual([true, false]);
});

test("a controlled toggle only shows the state it is given", async () => {
  const changes = [];
  render(
    <Toggle pressed onPressedChange={(p) => changes.push(p)}>
      Bold
    </Toggle>,
  );
  const bold = screen.getByRole("button", { name: "Bold" });
  await click(bold);
  expect(changes).toEqual([false]);
  expect(bold.getAttribute("aria-pressed")).toBe("true");
});

test("size and variant change its look, and className is merged", () => {
  render(
    <>
      <Toggle>Plain</Toggle>
      <Toggle size="sm" variant="outline" className="rounded-full">
        Outlined
      </Toggle>
    </>,
  );
  const plain = screen.getByRole("button", { name: "Plain" }).classList;
  const outlined = screen.getByRole("button", { name: "Outlined" }).classList;
  expect(plain.contains("h-9")).toBe(true);
  expect(plain.contains("border-transparent")).toBe(true);
  expect(outlined.contains("h-8")).toBe(true);
  expect(outlined.contains("border-transparent")).toBe(false);
  expect(outlined.contains("rounded-full")).toBe(true);
});
