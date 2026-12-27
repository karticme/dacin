import { expect, test } from "bun:test";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
} from "@/components/ui/input-group";

function Search({ addonChildren = <InputGroupText>@</InputGroupText> }) {
  return (
    <InputGroup aria-label="Search files">
      <InputGroupInput placeholder="Search" />
      <InputGroupAddon>{addonChildren}</InputGroupAddon>
      <InputGroupAddon align="inline-end">
        <button>Clear</button>
      </InputGroupAddon>
    </InputGroup>
  );
}

test("an input group is a group with an unstyled input and addons", () => {
  const { container } = render(<Search />);
  const group = screen.getByRole("group", { name: "Search files" });
  expect(group.dataset.slot).toBe("input-group");
  const control = screen.getByPlaceholderText("Search").parentElement;
  expect(control.dataset.slot).toBe("input-control");
  expect(control.hasAttribute("class")).toBe(false);
  const addons = container.querySelectorAll('[data-slot="input-group-addon"]');
  expect([...addons].map((addon) => addon.dataset.align)).toEqual([
    "inline-start",
    "inline-end",
  ]);
  expect(addons[0].className).toContain("order-first");
  expect(addons[1].className).toContain("order-last");
});

test("pressing on an addon's text focuses the input", () => {
  render(<Search />);
  const input = screen.getByPlaceholderText("Search");
  expect(document.activeElement).not.toBe(input);
  const pressed = fireEvent.mouseDown(screen.getByText("@"));
  expect(document.activeElement).toBe(input);
  expect(pressed).toBe(false);
});

test("pressing on a button in an addon leaves focus to the button", () => {
  render(<Search />);
  const input = screen.getByPlaceholderText("Search");
  const pressed = fireEvent.mouseDown(
    screen.getByRole("button", { name: "Clear" }),
  );
  expect(document.activeElement).not.toBe(input);
  expect(pressed).toBe(true);
});

test("block addons go above or below the textarea", () => {
  const { container } = render(
    <InputGroup>
      <InputGroupTextarea placeholder="Note" />
      <InputGroupAddon align="block-start">Title</InputGroupAddon>
      <InputGroupAddon align="block-end">0/100</InputGroupAddon>
    </InputGroup>,
  );
  expect(screen.getByPlaceholderText("Note").tagName).toBe("TEXTAREA");
  const [start, end] = container.querySelectorAll(
    '[data-slot="input-group-addon"]',
  );
  expect(start.className).toContain("order-first");
  expect(start.className).toContain("w-full");
  expect(end.className).toContain("order-last");
  expect(end.className).toContain("w-full");
});

test("className is merged into the group and its text", () => {
  render(
    <InputGroup aria-label="Url" className="w-64">
      <InputGroupText className="font-mono">https://</InputGroupText>
    </InputGroup>,
  );
  expect(
    screen.getByRole("group", { name: "Url" }).className.split(" "),
  ).toContain("w-64");
  expect(screen.getByText("https://").className.split(" ")).toContain(
    "font-mono",
  );
});
