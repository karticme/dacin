import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import {
  Frame,
  FrameDescription,
  FrameFooter,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/ui/frame";

test("a frame renders its parts with their slots and elements", () => {
  const { container } = render(
    <Frame>
      <FrameHeader>
        <FrameTitle>Devices</FrameTitle>
        <FrameDescription>Signed in</FrameDescription>
      </FrameHeader>
      <FramePanel>Mac</FramePanel>
      <FramePanel>Phone</FramePanel>
      <FrameFooter>2 devices</FrameFooter>
    </Frame>,
  );
  expect(
    [...container.querySelectorAll("[data-slot]")].map((el) => [
      el.dataset.slot,
      el.tagName,
    ]),
  ).toEqual([
    ["frame", "DIV"],
    ["frame-panel-header", "HEADER"],
    ["frame-panel-title", "DIV"],
    ["frame-panel-description", "DIV"],
    ["frame-panel", "DIV"],
    ["frame-panel", "DIV"],
    ["frame-panel-footer", "FOOTER"],
  ]);
  expect(screen.getByText("Devices")).toBeTruthy();
});

test("className is merged and wins over the part's own classes", () => {
  render(
    <Frame className="p-3" data-testid="frame">
      <FramePanel className="p-0">Body</FramePanel>
    </Frame>,
  );
  const frame = screen.getByTestId("frame").className.split(" ");
  expect(frame).toContain("p-3");
  expect(frame).not.toContain("p-1");
  const panel = screen.getByText("Body").className.split(" ");
  expect(panel).toContain("p-0");
  expect(panel).not.toContain("p-5");
});
