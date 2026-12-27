import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { click } from "../../helpers/react";

function Discard({ popupProps, footerVariant, onDiscard, ...props }) {
  return (
    <AlertDialog {...props}>
      <AlertDialogTrigger>Delete</AlertDialogTrigger>
      <AlertDialogPopup {...popupProps}>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete 3 files?</AlertDialogTitle>
          <AlertDialogDescription>
            This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter variant={footerVariant}>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose onClick={onDiscard}>Delete files</AlertDialogClose>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}

const open = () => click(screen.getByRole("button", { name: "Delete" }));

test("the trigger opens an alert dialog named and described by its text", async () => {
  render(<Discard />);
  const trigger = screen.getByRole("button", { name: "Delete" });
  expect(trigger.dataset.slot).toBe("alert-dialog-trigger");
  await open();
  const dialog = screen.getByRole("alertdialog", { name: "Delete 3 files?" });
  expect(dialog.dataset.slot).toBe("alert-dialog-popup");
  const description = screen.getByText("This cannot be undone.");
  expect(dialog.getAttribute("aria-describedby")).toBe(description.id);
  for (const slot of [
    "alert-dialog-backdrop",
    "alert-dialog-viewport",
    "alert-dialog-header",
    "alert-dialog-title",
    "alert-dialog-description",
    "alert-dialog-footer",
  ]) {
    expect(document.querySelector(`[data-slot="${slot}"]`)).not.toBeNull();
  }
});

test("there is no corner close button: the user must choose", async () => {
  render(<Discard />);
  await open();
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
});

test("pressing outside does not close it", async () => {
  render(<Discard />);
  await open();
  const backdrop = document.querySelector(
    '[data-slot="alert-dialog-backdrop"]',
  );
  await act(async () => {
    fireEvent.pointerDown(backdrop);
    fireEvent.mouseDown(backdrop);
    fireEvent.pointerUp(backdrop);
    fireEvent.mouseUp(backdrop);
    fireEvent.click(backdrop);
  });
  expect(screen.getByRole("alertdialog")).toBeTruthy();
});

test("Escape closes it", async () => {
  render(<Discard />);
  await open();
  await act(async () => {
    fireEvent.keyDown(document.activeElement, { key: "Escape" });
  });
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("each close button closes it and runs its own action", async () => {
  let discarded = 0;
  render(<Discard onDiscard={() => discarded++} />);
  await open();
  await click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(discarded).toBe(0);
  await open();
  const confirm = screen.getByRole("button", { name: "Delete files" });
  expect(confirm.dataset.slot).toBe("alert-dialog-close");
  await click(confirm);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(discarded).toBe(1);
});

test("a controlled alert dialog follows its open prop", async () => {
  const changes = [];
  const { rerender } = render(
    <Discard open onOpenChange={(open) => changes.push(open)} />,
  );
  await act(async () => {});
  await click(screen.getByRole("button", { name: "Cancel" }));
  expect(changes).toEqual([false]);
  expect(screen.getByRole("alertdialog")).toBeTruthy();
  rerender(<Discard open={false} onOpenChange={() => {}} />);
  await act(async () => {});
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("the footer variant and className change the look", async () => {
  const { rerender } = render(
    <Discard defaultOpen popupProps={{ className: "max-w-sm" }} />,
  );
  await act(async () => {});
  const footer = () =>
    document.querySelector('[data-slot="alert-dialog-footer"]');
  expect(footer().className).toContain("border-t");
  const popup = screen.getByRole("alertdialog").className.split(" ");
  expect(popup).toContain("max-w-sm");
  expect(popup).not.toContain("max-w-lg");
  rerender(<Discard defaultOpen footerVariant="bare" />);
  expect(footer().className).not.toContain("border-t");
  expect(footer().className).toContain("pb-6");
});

test("AlertDialogContent is the popup", async () => {
  render(
    <AlertDialog defaultOpen>
      <AlertDialogContent>
        <AlertDialogTitle>Sure?</AlertDialogTitle>
      </AlertDialogContent>
    </AlertDialog>,
  );
  await act(async () => {});
  expect(screen.getByRole("alertdialog", { name: "Sure?" }).dataset.slot).toBe(
    "alert-dialog-popup",
  );
});
