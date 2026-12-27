import { expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  Sheet,
  SheetClose,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetPanel,
  SheetPopup,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { click, settle } from "../../helpers/react";

function Transfers({ popupProps, footerProps, ...props }) {
  return (
    <Sheet {...props}>
      <SheetTrigger>Transfers</SheetTrigger>
      <SheetPopup {...popupProps}>
        <SheetHeader>
          <SheetTitle>Uploads</SheetTitle>
          <SheetDescription>Files on their way</SheetDescription>
        </SheetHeader>
        <SheetPanel>photo.jpg</SheetPanel>
        <SheetFooter {...footerProps}>
          <SheetClose>Hide</SheetClose>
        </SheetFooter>
      </SheetPopup>
    </Sheet>
  );
}

const open = async (ui) => {
  render(ui);
  await click(screen.getByRole("button", { name: "Transfers" }));
  return screen.getByRole("dialog", { name: "Uploads" });
};

test("opens on its trigger as a dialog named and described by its header", async () => {
  const dialog = await open(<Transfers />);
  expect(dialog.dataset.slot).toBe("sheet-popup");
  expect(dialog.getAttribute("aria-describedby")).toBe(
    screen.getByText("Files on their way").id,
  );
  for (const slot of ["sheet-header", "sheet-panel", "sheet-footer"]) {
    expect(dialog.querySelector(`[data-slot=${slot}]`)).not.toBeNull();
  }
  expect(screen.getByText("photo.jpg")).toBeTruthy();
});

test("closes on Escape", async () => {
  await open(<Transfers />);
  await act(async () =>
    fireEvent.keyDown(document.activeElement, { key: "Escape" }),
  );
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("closes from the corner close button and from SheetClose", async () => {
  await open(<Transfers />);
  await click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();

  await click(screen.getByRole("button", { name: "Transfers" }));
  await click(screen.getByRole("button", { name: "Hide" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the corner close button can be left out", async () => {
  await open(<Transfers popupProps={{ showCloseButton: false }} />);
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
});

test("slides in from the right by default, or from the side it is given", async () => {
  const right = await open(<Transfers />);
  expect(right.classList.contains("border-s")).toBe(true);
  expect(
    right
      .closest("[data-slot=sheet-viewport]")
      .classList.contains("justify-end"),
  ).toBe(true);
  await click(screen.getByRole("button", { name: "Close" }));

  render(
    <Sheet defaultOpen>
      <SheetPopup side="bottom" variant="inset" className="max-h-96">
        <SheetTitle>Bottom</SheetTitle>
      </SheetPopup>
    </Sheet>,
  );
  await settle();
  const bottom = screen.getByRole("dialog", { name: "Bottom" });
  expect(bottom.classList.contains("border-t")).toBe(true);
  expect(bottom.classList.contains("sm:rounded-2xl")).toBe(true);
  expect(bottom.classList.contains("max-h-96")).toBe(true);
  expect(
    bottom
      .closest("[data-slot=sheet-viewport]")
      .classList.contains("grid-rows-[1fr_auto]"),
  ).toBe(true);
});

test("the footer has a bar by default and none when bare", async () => {
  const footer = (dialog) => dialog.querySelector("[data-slot=sheet-footer]");
  const plain = await open(<Transfers />);
  expect(footer(plain).classList.contains("border-t")).toBe(true);
  await click(screen.getByRole("button", { name: "Close" }));
  cleanup();

  const bare = await open(<Transfers footerProps={{ variant: "bare" }} />);
  expect(footer(bare).classList.contains("border-t")).toBe(false);
  expect(footer(bare).classList.contains("pb-6")).toBe(true);
});

test("a controlled sheet follows its open prop", async () => {
  const asked = [];
  render(<Transfers open={false} onOpenChange={(o) => asked.push(o)} />);
  await click(screen.getByRole("button", { name: "Transfers" }));
  expect(asked).toEqual([true]);
  expect(screen.queryByRole("dialog")).toBeNull();
});
