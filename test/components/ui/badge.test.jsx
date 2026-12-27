import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { Badge, badgeVariants } from "@/components/ui/badge";

test("a badge is a span with its slot and the default look", () => {
  render(<Badge>New</Badge>);
  const badge = screen.getByText("New");
  expect(badge.tagName).toBe("SPAN");
  expect(badge.dataset.slot).toBe("badge");
  expect(badge.className).toContain("bg-primary");
  expect(badge.className).toContain("h-5.5");
});

test("variant and size change the classes, and className is merged", () => {
  render(
    <Badge variant="outline" size="lg" className="ms-2 h-8">
      3
    </Badge>,
  );
  const classes = screen.getByText("3").className.split(" ");
  expect(classes).toContain("border-input");
  expect(classes).toContain("min-w-6.5");
  expect(classes).toContain("ms-2");
  expect(classes).toContain("h-8");
  expect(classes).not.toContain("h-6.5");
});

test("every variant has its own colours", () => {
  expect(badgeVariants({ variant: "destructive" })).toContain("bg-destructive");
  expect(badgeVariants({ variant: "error" })).toContain("bg-destructive/8");
  expect(badgeVariants({ variant: "info" })).toContain("bg-info/8");
  expect(badgeVariants({ variant: "secondary" })).toContain("bg-secondary");
  expect(badgeVariants({ variant: "success" })).toContain("bg-success/8");
  expect(badgeVariants({ variant: "warning" })).toContain("bg-warning/8");
  expect(badgeVariants({ size: "sm" })).toContain("h-5");
});

test("a badge can render as a link", () => {
  render(<Badge render={<a href="/tags/work" />}>work</Badge>);
  const link = screen.getByRole("link", { name: "work" });
  expect(link.getAttribute("href")).toBe("/tags/work");
  expect(link.dataset.slot).toBe("badge");
});
