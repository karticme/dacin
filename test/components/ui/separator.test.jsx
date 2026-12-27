import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { Separator } from "@/components/ui/separator";

test("is a horizontal separator by default", () => {
  render(<Separator />);
  const separator = screen.getByRole("separator");
  expect(separator.dataset.slot).toBe("separator");
  expect(separator.dataset.orientation).toBe("horizontal");
});

test("can stand vertically and takes extra classes", () => {
  render(<Separator orientation="vertical" className="h-6" />);
  const separator = screen.getByRole("separator");
  expect(separator.getAttribute("aria-orientation")).toBe("vertical");
  expect(separator.dataset.orientation).toBe("vertical");
  expect(separator.classList.contains("h-6")).toBe(true);
  expect(separator.classList.contains("bg-border")).toBe(true);
});
