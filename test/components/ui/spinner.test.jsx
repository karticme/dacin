import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { Spinner } from "@/components/ui/spinner";

test("announces itself as a loading status that spins", () => {
  render(<Spinner />);
  const spinner = screen.getByRole("status", { name: "Loading" });
  expect(spinner.classList.contains("animate-spin")).toBe(true);
});

test("takes extra classes and props", () => {
  render(<Spinner className="size-6" data-testid="spin" aria-label="Saving" />);
  const spinner = screen.getByRole("status", { name: "Saving" });
  expect(spinner.dataset.testid).toBe("spin");
  expect(spinner.classList.contains("size-6")).toBe(true);
  expect(spinner.classList.contains("animate-spin")).toBe(true);
});
