import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { click } from "../../helpers/react";

function Rename({ popupProps, footerVariant, ...props }) {
  return (
    <Dialog {...props}>
      <DialogTrigger>Rename</DialogTrigger>
      <DialogPopup {...popupProps}>
        <DialogHeader>
          <DialogTitle>Rename file</DialogTitle>
          <DialogDescription>Pick a new name.</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <input aria-label="Name" />
        </DialogPanel>
        <DialogFooter variant={footerVariant}>
          <DialogClose>Cancel</DialogClose>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

const open = () => click(screen.getByRole("button", { name: "Rename" }));

const escape = () =>
  act(async () => {
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
  });

test("the trigger opens a dialog named and described by its title", async () => {
  render(<Rename />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: "Rename" }).dataset.slot).toBe(
    "dialog-trigger",
  );
  await open();
  const dialog = screen.getByRole("dialog", { name: "Rename file" });
  expect(dialog.dataset.slot).toBe("dialog-popup");
  const description = screen.getByText("Pick a new name.");
  expect(description.dataset.slot).toBe("dialog-description");
  expect(dialog.getAttribute("aria-describedby")).toBe(description.id);
  for (const slot of [
    "dialog-backdrop",
    "dialog-viewport",
    "dialog-header",
    "dialog-title",
    "dialog-panel",
    "dialog-footer",
  ]) {
    expect(document.querySelector(`[data-slot="${slot}"]`)).not.toBeNull();
  }
});

test("Escape closes the dialog", async () => {
  const changes = [];
  render(<Rename onOpenChange={(open) => changes.push(open)} />);
  await open();
  await escape();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(changes).toEqual([true, false]);
});

test("pressing outside the dialog closes it", async () => {
  render(<Rename />);
  await open();
  const backdrop = document.querySelector('[data-slot="dialog-backdrop"]');
  await act(async () => {
    fireEvent.pointerDown(backdrop);
    fireEvent.mouseDown(backdrop);
    fireEvent.pointerUp(backdrop);
    fireEvent.mouseUp(backdrop);
    fireEvent.click(backdrop);
  });
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the close button in the corner closes the dialog", async () => {
  render(<Rename />);
  await open();
  await click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a DialogClose closes the dialog", async () => {
  render(<Rename />);
  await open();
  const cancel = screen.getByRole("button", { name: "Cancel" });
  expect(cancel.dataset.slot).toBe("dialog-close");
  await click(cancel);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the corner close button can be left out", async () => {
  render(<Rename popupProps={{ showCloseButton: false }} />);
  await open();
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
});

test("a controlled dialog opens and closes with its open prop", async () => {
  const changes = [];
  const { rerender } = render(
    <Rename open={false} onOpenChange={(open) => changes.push(open)} />,
  );
  await open();
  expect(changes).toEqual([true]);
  expect(screen.queryByRole("dialog")).toBeNull();
  rerender(<Rename open onOpenChange={(open) => changes.push(open)} />);
  expect(screen.getByRole("dialog", { name: "Rename file" })).toBeTruthy();
  await escape();
  expect(changes).toEqual([true, false]);
  expect(screen.getByRole("dialog")).toBeTruthy();
});

test("the footer variant changes its look, and className is merged", async () => {
  const { rerender } = render(
    <Rename defaultOpen popupProps={{ className: "max-w-lg" }} />,
  );
  await act(async () => {});
  const footer = () => document.querySelector('[data-slot="dialog-footer"]');
  expect(footer().className).toContain("border-t");
  const popup = screen.getByRole("dialog").className.split(" ");
  expect(popup).toContain("max-w-lg");
  expect(popup).not.toContain("max-w-md");
  rerender(<Rename defaultOpen footerVariant="bare" />);
  expect(footer().className).not.toContain("border-t");
  expect(footer().className).toContain("pb-6");
});

test("DialogContent is the popup with its close button", async () => {
  render(
    <Dialog defaultOpen>
      <DialogContent>
        <DialogTitle>Info</DialogTitle>
      </DialogContent>
    </Dialog>,
  );
  await act(async () => {});
  expect(screen.getByRole("dialog", { name: "Info" }).dataset.slot).toBe(
    "dialog-popup",
  );
  expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
});
