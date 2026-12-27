import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  Tooltip,
  TooltipPopup,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { settle } from "../../helpers/react";

function Hint(props) {
  return (
    <TooltipProvider>
      <Tooltip {...props}>
        <TooltipTrigger delay={0} render={<button type="button" />}>
          Upload
        </TooltipTrigger>
        <TooltipPopup className="max-w-40">
          Send files to the cloud
        </TooltipPopup>
      </Tooltip>
    </TooltipProvider>
  );
}

const hover = async (el) => {
  await act(async () => {
    fireEvent.pointerEnter(el, { pointerType: "mouse" });
    fireEvent.mouseEnter(el);
    fireEvent.mouseMove(el);
  });
  await settle(10);
};

const leave = async (el) => {
  await act(async () => {
    fireEvent.pointerLeave(el, { pointerType: "mouse" });
    fireEvent.mouseLeave(el);
  });
  await settle(10);
};

const popup = () => document.querySelector("[data-slot=tooltip-popup]");

test("shows its text while the trigger is hovered", async () => {
  render(<Hint />);
  const trigger = screen.getByRole("button", { name: "Upload" });
  expect(popup()).toBeNull();
  await hover(trigger);
  expect(popup().textContent).toBe("Send files to the cloud");
  expect(popup().classList.contains("max-w-40")).toBe(true);
  await leave(trigger);
  expect(popup()).toBeNull();
});

test("Escape hides an open tooltip", async () => {
  render(<Hint />);
  const trigger = screen.getByRole("button", { name: "Upload" });
  await hover(trigger);
  await act(async () => fireEvent.keyDown(trigger, { key: "Escape" }));
  await settle(10);
  expect(popup()).toBeNull();
});

test("sits above its trigger by default", async () => {
  render(<Hint defaultOpen />);
  await settle();
  expect(popup().dataset.side).toBe("top");
});

test("a disabled tooltip never shows", async () => {
  render(<Hint disabled />);
  await hover(screen.getByRole("button", { name: "Upload" }));
  expect(popup()).toBeNull();
});
