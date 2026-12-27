import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";

test("an alert is announced and renders its parts with their slots", () => {
  render(
    <Alert>
      <AlertTitle>Upload failed</AlertTitle>
      <AlertDescription>The file is too large.</AlertDescription>
      <AlertAction>
        <button>Retry</button>
      </AlertAction>
    </Alert>,
  );
  const alert = screen.getByRole("alert");
  expect(alert.dataset.slot).toBe("alert");
  expect(alert.textContent).toContain("Upload failed");
  expect(screen.getByText("Upload failed").dataset.slot).toBe("alert-title");
  expect(screen.getByText("The file is too large.").dataset.slot).toBe(
    "alert-description",
  );
  expect(
    screen.getByRole("button", { name: "Retry" }).parentElement.dataset.slot,
  ).toBe("alert-action");
});

test("each variant has its own colours", () => {
  const { rerender } = render(<Alert>Plain</Alert>);
  expect(screen.getByRole("alert").className).toContain("bg-transparent");
  for (const [variant, colour] of [
    ["error", "border-destructive/32"],
    ["info", "border-info/32"],
    ["success", "border-success/32"],
    ["warning", "border-warning/32"],
  ]) {
    rerender(<Alert variant={variant}>Text</Alert>);
    expect(screen.getByRole("alert").className).toContain(colour);
  }
});

test("className is added to each part, and wins over its own classes", () => {
  render(
    <Alert className="mt-4 rounded-none">
      <AlertTitle className="font-bold">Title</AlertTitle>
    </Alert>,
  );
  const classes = screen.getByRole("alert").className.split(" ");
  expect(classes).toContain("mt-4");
  expect(classes).toContain("rounded-none");
  expect(classes).not.toContain("rounded-xl");
  const title = screen.getByText("Title").className.split(" ");
  expect(title).toContain("font-bold");
  expect(title).not.toContain("font-medium");
});
