import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import {
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
} from "@/components/ui/progress";

test("without children it draws a track and an indicator", () => {
  const { container } = render(<Progress value={60} aria-label="Upload" />);
  const bar = screen.getByRole("progressbar", { name: "Upload" });
  expect(bar.dataset.slot).toBe("progress");
  expect(bar.getAttribute("aria-valuenow")).toBe("60");
  expect(
    container.querySelector(
      "[data-slot=progress-track] [data-slot=progress-indicator]",
    ),
  ).not.toBeNull();
});

test("a label names the bar and the value is shown as a percentage", () => {
  render(
    <Progress value={25} locale="en-US">
      <ProgressLabel>Uploading</ProgressLabel>
      <ProgressValue />
      <ProgressTrack>
        <ProgressIndicator />
      </ProgressTrack>
    </Progress>,
  );
  const bar = screen.getByRole("progressbar", { name: "Uploading" });
  expect(bar.querySelector("[data-slot=progress-value]").textContent).toBe(
    "25%",
  );
});

test("a null value means the progress is not known yet", () => {
  render(<Progress value={null} aria-label="Preparing" />);
  const bar = screen.getByRole("progressbar", { name: "Preparing" });
  expect(bar.getAttribute("aria-valuenow")).toBeNull();
  expect(bar.hasAttribute("data-indeterminate")).toBe(true);
});

test("reaching the maximum marks it complete", () => {
  render(<Progress value={100} aria-label="Done" />);
  expect(
    screen
      .getByRole("progressbar", { name: "Done" })
      .hasAttribute("data-complete"),
  ).toBe(true);
});
