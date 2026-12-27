import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import {
  Meter,
  MeterIndicator,
  MeterLabel,
  MeterTrack,
  MeterValue,
} from "@/components/ui/meter";

test("without children it draws a track and an indicator", () => {
  const { container } = render(<Meter value={30} aria-label="Storage" />);
  const meter = screen.getByRole("meter", { name: "Storage" });
  expect(meter.getAttribute("aria-valuenow")).toBe("30");
  expect(
    container.querySelector(
      "[data-slot=meter-track] [data-slot=meter-indicator]",
    ),
  ).not.toBeNull();
});

test("a label names the meter and the value is shown as a percentage", () => {
  render(
    <Meter value={42} locale="en-US" className="max-w-40">
      <MeterLabel>Storage used</MeterLabel>
      <MeterValue />
      <MeterTrack>
        <MeterIndicator className="bg-warning" />
      </MeterTrack>
    </Meter>,
  );
  const meter = screen.getByRole("meter", { name: "Storage used" });
  expect(meter.classList.contains("max-w-40")).toBe(true);
  expect(meter.querySelector("[data-slot=meter-value]").textContent).toBe(
    "42%",
  );
  expect(
    meter
      .querySelector("[data-slot=meter-indicator]")
      .classList.contains("bg-warning"),
  ).toBe(true);
});
