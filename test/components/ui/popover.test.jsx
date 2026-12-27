import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  Popover,
  PopoverClose,
  PopoverDescription,
  PopoverPopup,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { click, settle } from "../../helpers/react";

function Info({ popupProps, ...props }) {
  return (
    <Popover {...props}>
      <PopoverTrigger>Details</PopoverTrigger>
      <PopoverPopup {...popupProps}>
        <PopoverTitle>File info</PopoverTitle>
        <PopoverDescription>Size and dates</PopoverDescription>
        <PopoverClose>Done</PopoverClose>
      </PopoverPopup>
    </Popover>
  );
}

const pressEscape = async () => {
  await act(async () =>
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    }),
  );
  await settle();
};

test("opens on its trigger as a dialog named by its title", async () => {
  render(<Info />);
  expect(screen.queryByRole("dialog")).toBeNull();
  await click(screen.getByRole("button", { name: "Details" }));
  const popup = screen.getByRole("dialog", { name: "File info" });
  expect(popup.dataset.slot).toBe("popover-popup");
  expect(popup.getAttribute("aria-describedby")).toBe(
    screen.getByText("Size and dates").id,
  );
  expect(
    screen
      .getByRole("button", { name: "Details" })
      .getAttribute("aria-expanded"),
  ).toBe("true");
});

test("closes on Escape", async () => {
  render(<Info />);
  await click(screen.getByRole("button", { name: "Details" }));
  await pressEscape();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("closes from its close button", async () => {
  render(<Info />);
  await click(screen.getByRole("button", { name: "Details" }));
  await click(screen.getByRole("button", { name: "Done" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a controlled popover asks to change and follows its open prop", async () => {
  const asked = [];
  const { rerender } = render(
    <Info open={false} onOpenChange={(open) => asked.push(open)} />,
  );
  await click(screen.getByRole("button", { name: "Details" }));
  expect(asked).toEqual([true]);
  expect(screen.queryByRole("dialog")).toBeNull();

  rerender(<Info open onOpenChange={(open) => asked.push(open)} />);
  await settle();
  expect(screen.getByRole("dialog", { name: "File info" })).toBeTruthy();
  await pressEscape();
  expect(asked).toEqual([true, false]);
});

test("the tooltip style makes a compact popup, and className is merged", async () => {
  render(
    <Info defaultOpen popupProps={{ tooltipStyle: true, className: "w-80" }} />,
  );
  await settle();
  const popup = screen.getByRole("dialog");
  expect(popup.classList.contains("text-xs")).toBe(true);
  expect(popup.classList.contains("w-80")).toBe(true);
  expect(
    popup
      .querySelector("[data-slot=popover-viewport]")
      .classList.contains("py-1"),
  ).toBe(true);
});
