import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { Input } from "@/components/ui/input";
import { type } from "../../helpers/react";

test("an input sits in a styled control with its size", () => {
  render(<Input placeholder="Search" />);
  const input = screen.getByPlaceholderText("Search");
  expect(input.tagName).toBe("INPUT");
  expect(input.dataset.slot).toBe("input");
  const control = input.parentElement;
  expect(control.dataset.slot).toBe("input-control");
  expect(control.dataset.size).toBe("default");
  expect(control.className).toContain("border-input");
});

test("size changes the input height", () => {
  const { rerender } = render(<Input placeholder="Name" size="sm" />);
  const input = () => screen.getByPlaceholderText("Name");
  expect(input().className).toContain("h-7.5");
  expect(input().parentElement.dataset.size).toBe("sm");
  rerender(<Input placeholder="Name" size="lg" />);
  expect(input().className).toContain("h-9.5");
  expect(input().parentElement.dataset.size).toBe("lg");
});

test("a numeric size goes to the native size attribute", () => {
  render(<Input placeholder="Code" size={6} />);
  expect(screen.getByPlaceholderText("Code").getAttribute("size")).toBe("6");
});

test("unstyled drops the control's classes, and className goes on the control", () => {
  const { rerender } = render(<Input placeholder="Plain" unstyled />);
  const control = () => screen.getByPlaceholderText("Plain").parentElement;
  expect(control().hasAttribute("class")).toBe(false);
  rerender(<Input placeholder="Plain" className="w-40 rounded-none" />);
  const classes = control().className.split(" ");
  expect(classes).toContain("w-40");
  expect(classes).toContain("rounded-none");
  expect(classes).not.toContain("rounded-lg");
});

test("typing reports the new value", async () => {
  const values = [];
  render(
    <Input placeholder="Name" onValueChange={(value) => values.push(value)} />,
  );
  await type(screen.getByPlaceholderText("Name"), "Photos");
  expect(values).toEqual(["Photos"]);
  expect(screen.getByPlaceholderText("Name").value).toBe("Photos");
});

test("a controlled input shows the value it is given", () => {
  const { rerender } = render(
    <Input placeholder="Name" value="a" onValueChange={() => {}} />,
  );
  expect(screen.getByPlaceholderText("Name").value).toBe("a");
  rerender(<Input placeholder="Name" value="b" onValueChange={() => {}} />);
  expect(screen.getByPlaceholderText("Name").value).toBe("b");
});

test("a native input takes a plain style and onChange", async () => {
  const values = [];
  render(
    <Input
      nativeInput
      placeholder="Raw"
      style={{ color: "red" }}
      onChange={(event) => values.push(event.target.value)}
    />,
  );
  const input = screen.getByPlaceholderText("Raw");
  expect(input.style.color).toBe("red");
  await type(input, "x");
  expect(values).toEqual(["x"]);
});

test("search and file inputs get their own classes", () => {
  render(
    <>
      <Input placeholder="Find" type="search" />
      <Input data-testid="file" type="file" />
    </>,
  );
  expect(screen.getByPlaceholderText("Find").className).toContain(
    "[&::-webkit-search-cancel-button]:appearance-none",
  );
  expect(screen.getByTestId("file").className).toContain("file:me-3");
});
