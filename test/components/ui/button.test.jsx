import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { Button, buttonVariants } from "@/components/ui/button";
import { click } from "../../helpers/react";

test("a button renders as a plain button with its slot", () => {
  render(<Button>Save</Button>);
  const button = screen.getByRole("button", { name: "Save" });
  expect(button.tagName).toBe("BUTTON");
  expect(button.getAttribute("type")).toBe("button");
  expect(button.dataset.slot).toBe("button");
});

test("variant and size change the classes, and className wins over them", () => {
  render(
    <Button variant="destructive" size="sm" className="h-12 extra">
      Delete
    </Button>,
  );
  const button = screen.getByRole("button", { name: "Delete" });
  expect(button.className).toContain("bg-destructive");
  expect(button.className).toContain("gap-1.5");
  expect(button.className).toContain("extra");
  expect(button.className.split(" ")).toContain("h-12");
  expect(button.className.split(" ")).not.toContain("h-8");
});

test("without props it uses the default variant and size", () => {
  expect(buttonVariants()).toContain("bg-primary");
  expect(buttonVariants()).toContain("h-9");
  expect(buttonVariants({ variant: "ghost", size: "icon" })).toContain(
    "border-transparent",
  );
  expect(buttonVariants({ size: "icon" })).toContain("size-9");
});

test("a click calls onClick", async () => {
  let clicks = 0;
  render(<Button onClick={() => clicks++}>Go</Button>);
  await click(screen.getByRole("button", { name: "Go" }));
  expect(clicks).toBe(1);
});

test("a disabled button can't be clicked", async () => {
  let clicks = 0;
  render(
    <Button disabled onClick={() => clicks++}>
      Go
    </Button>,
  );
  const button = screen.getByRole("button", { name: "Go" });
  expect(button.disabled).toBe(true);
  await click(button);
  expect(clicks).toBe(0);
});

test("a loading button shows a spinner and is disabled", async () => {
  let clicks = 0;
  render(
    <Button loading onClick={() => clicks++}>
      Upload
    </Button>,
  );
  const button = screen.getByRole("button", { name: /Upload/ });
  expect(button.disabled).toBe(true);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(button.hasAttribute("data-loading")).toBe(true);
  expect(
    button.querySelector('[data-slot="button-loading-indicator"]'),
  ).not.toBeNull();
  expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
  await click(button);
  expect(clicks).toBe(0);
});

test("a button rendered as a link has no button type", () => {
  render(
    <Button render={<a href="/files" />} variant="link">
      Files
    </Button>,
  );
  const link = screen.getByRole("link", { name: "Files" });
  expect(link.getAttribute("href")).toBe("/files");
  expect(link.hasAttribute("type")).toBe(false);
  expect(link.dataset.slot).toBe("button");
  expect(link.className).toContain("underline-offset-4");
});
