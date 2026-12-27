import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  Drawer,
  DrawerBar,
  DrawerClose,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerMenu,
  DrawerMenuCheckboxItem,
  DrawerMenuGroup,
  DrawerMenuGroupLabel,
  DrawerMenuItem,
  DrawerMenuRadioGroup,
  DrawerMenuRadioItem,
  DrawerMenuSeparator,
  DrawerMenuTrigger,
  DrawerPanel,
  DrawerPopup,
  DrawerSwipeArea,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { click, settle } from "../../helpers/react";

function Shortcuts({ popupProps, ...props }) {
  return (
    <Drawer {...props}>
      <DrawerTrigger>Shortcuts</DrawerTrigger>
      <DrawerPopup {...popupProps}>
        <DrawerHeader>
          <DrawerTitle>Keyboard shortcuts</DrawerTitle>
          <DrawerDescription>Work faster.</DrawerDescription>
        </DrawerHeader>
        <DrawerPanel>List</DrawerPanel>
        <DrawerFooter>
          <DrawerClose>Done</DrawerClose>
        </DrawerFooter>
      </DrawerPopup>
    </Drawer>
  );
}

const open = () => click(screen.getByRole("button", { name: "Shortcuts" }));
const popup = () => screen.getByRole("dialog", { name: "Keyboard shortcuts" });

test("the trigger opens a drawer named and described by its title", async () => {
  render(<Shortcuts />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: "Shortcuts" }).dataset.slot).toBe(
    "drawer-trigger",
  );
  await open();
  expect(popup().dataset.slot).toBe("drawer-popup");
  expect(popup().getAttribute("aria-describedby")).toBe(
    screen.getByText("Work faster.").id,
  );
  for (const slot of [
    "drawer-backdrop",
    "drawer-viewport",
    "drawer-header",
    "drawer-title",
    "drawer-description",
    "drawer-panel",
    "drawer-footer",
  ]) {
    expect(document.querySelector(`[data-slot="${slot}"]`)).not.toBeNull();
  }
});

test("Escape and the close part close the drawer", async () => {
  const changes = [];
  render(<Shortcuts onOpenChange={(open) => changes.push(open)} />);
  await open();
  await act(async () => {
    fireEvent.keyDown(document.activeElement, { key: "Escape" });
  });
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
  await open();
  const done = screen.getByRole("button", { name: "Done" });
  expect(done.dataset.slot).toBe("drawer-close");
  await click(done);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(changes).toEqual([true, false, true, false]);
});

test("it opens from the bottom by default and swipes down to close", async () => {
  render(<Shortcuts defaultOpen />);
  await settle();
  expect(popup().dataset.swipeDirection).toBe("down");
  expect(popup().className).toContain("rounded-t-2xl");
  expect(
    document.querySelector('[data-slot="drawer-viewport"]').className,
  ).toContain("grid-rows-[1fr_auto]");
});

test("the position sets the side, the swipe direction and the shape", async () => {
  for (const [position, direction, shape] of [
    ["right", "right", "rounded-s-2xl"],
    ["left", "left", "rounded-e-2xl"],
    ["top", "up", "rounded-b-2xl"],
  ]) {
    const { unmount } = render(<Shortcuts defaultOpen position={position} />);
    await settle();
    expect(popup().dataset.swipeDirection).toBe(direction);
    expect(popup().className).toContain(shape);
    unmount();
  }
});

test("a swipe direction given by the caller wins over the position", async () => {
  render(<Shortcuts defaultOpen position="right" swipeDirection="down" />);
  await settle();
  expect(popup().dataset.swipeDirection).toBe("down");
});

test("the straight variant has no rounded corners, the inset one has a gap", async () => {
  const { unmount } = render(
    <Shortcuts defaultOpen popupProps={{ variant: "straight" }} />,
  );
  await settle();
  expect(popup().className).not.toContain("rounded-t-2xl");
  unmount();
  render(<Shortcuts defaultOpen popupProps={{ variant: "inset" }} />);
  await settle();
  expect(
    document.querySelector('[data-slot="drawer-viewport"]').className,
  ).toContain("px-(--inset)");
});

test("the close button and the bar only show when asked for", async () => {
  const { unmount } = render(<Shortcuts defaultOpen />);
  await settle();
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  expect(document.querySelector('[data-slot="drawer-bar"]')).toBeNull();
  unmount();
  render(
    <Shortcuts
      defaultOpen
      popupProps={{ showCloseButton: true, showBar: true }}
    />,
  );
  await settle();
  const bar = document.querySelector('[data-slot="drawer-bar"]');
  expect(bar.getAttribute("aria-hidden")).toBe("true");
  expect(bar.className).toContain("top-0");
  await click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the bar and the swipe area follow the drawer's side", () => {
  const { container } = render(
    <Drawer position="left">
      <DrawerSwipeArea />
      <DrawerBar />
    </Drawer>,
  );
  const area = container.querySelector('[data-slot="drawer-swipe-area"]');
  expect(area.className).toContain("left-0");
  expect(area.className).toContain("w-8");
  const bar = container.querySelector('[data-slot="drawer-bar"]');
  expect(bar.className).toContain("right-0");
  expect(bar.className).toContain("before:h-12");
});

test("parts that allow selection mark themselves as drawer content", async () => {
  render(
    <Drawer defaultOpen>
      <DrawerPopup>
        <DrawerTitle>Info</DrawerTitle>
        <DrawerHeader>Head</DrawerHeader>
        <DrawerPanel scrollable={false}>Body</DrawerPanel>
        <DrawerFooter allowSelection={false}>Foot</DrawerFooter>
      </DrawerPopup>
    </Drawer>,
  );
  await settle();
  const head = screen.getByText("Head");
  expect(head.hasAttribute("data-drawer-content")).toBe(false);
  expect(head.className).toContain("cursor-default");
  const body = screen.getByText("Body");
  expect(body.hasAttribute("data-drawer-content")).toBe(true);
  expect(body.closest('[data-slot="scroll-area-viewport"]')).toBeNull();
  const foot = screen.getByText("Foot");
  expect(foot.hasAttribute("data-drawer-content")).toBe(false);
  expect(foot.className).toContain("cursor-default");
});

test("a drawer menu has items, checkbox items and radio items that work", async () => {
  const picked = [];
  const sorted = [];
  render(
    <Drawer defaultOpen>
      <DrawerPopup>
        <DrawerTitle>Menu</DrawerTitle>
        <DrawerMenu aria-label="Actions">
          <DrawerMenuGroup>
            <DrawerMenuGroupLabel>File</DrawerMenuGroupLabel>
            <DrawerMenuItem onClick={() => picked.push("rename")}>
              Rename
            </DrawerMenuItem>
            <DrawerMenuItem variant="destructive" disabled>
              Delete
            </DrawerMenuItem>
          </DrawerMenuGroup>
          <DrawerMenuSeparator />
          <DrawerMenuCheckboxItem>Show hidden</DrawerMenuCheckboxItem>
          <DrawerMenuCheckboxItem variant="switch" defaultChecked>
            Thumbnails
          </DrawerMenuCheckboxItem>
          <DrawerMenuRadioGroup
            aria-label="Sort"
            defaultValue="name"
            onValueChange={(value) => sorted.push(value)}
          >
            <DrawerMenuRadioItem value="name">Name</DrawerMenuRadioItem>
            <DrawerMenuRadioItem value="date">Date</DrawerMenuRadioItem>
          </DrawerMenuRadioGroup>
        </DrawerMenu>
      </DrawerPopup>
    </Drawer>,
  );
  await settle();
  const menu = screen.getByRole("navigation", { name: "Actions" });
  expect(menu.dataset.slot).toBe("drawer-menu");
  expect(screen.getByText("File").dataset.slot).toBe("drawer-menu-group-label");
  expect(
    document.querySelector('[data-slot="drawer-menu-separator"]'),
  ).not.toBeNull();

  await click(screen.getByRole("button", { name: "Rename" }));
  expect(picked).toEqual(["rename"]);
  const remove = screen.getByRole("button", { name: "Delete" });
  expect(remove.dataset.variant).toBe("destructive");
  expect(remove.disabled).toBe(true);

  const hidden = screen.getByRole("checkbox", { name: "Show hidden" });
  expect(hidden.getAttribute("aria-checked")).toBe("false");
  await click(hidden);
  expect(hidden.getAttribute("aria-checked")).toBe("true");
  expect(hidden.querySelector("svg")).not.toBeNull();
  const thumbnails = screen.getByRole("checkbox", { name: "Thumbnails" });
  expect(thumbnails.getAttribute("aria-checked")).toBe("true");
  expect(thumbnails.className).toContain("grid-cols-[minmax(0,1fr)_auto]");

  const sort = screen.getByRole("radiogroup", { name: "Sort" });
  expect(sort.dataset.slot).toBe("drawer-menu-radio-group");
  await click(screen.getByRole("radio", { name: "Date" }));
  expect(sorted).toEqual(["date"]);
  expect(
    screen.getByRole("radio", { name: "Date" }).getAttribute("aria-checked"),
  ).toBe("true");
  expect(
    screen.getByRole("radio", { name: "Name" }).getAttribute("aria-checked"),
  ).toBe("false");
});

test("a menu trigger opens a nested drawer", async () => {
  render(
    <Drawer defaultOpen>
      <DrawerPopup>
        <DrawerTitle>Settings</DrawerTitle>
        <Drawer>
          <DrawerMenuTrigger>Theme</DrawerMenuTrigger>
          <DrawerPopup>
            <DrawerTitle>Pick a theme</DrawerTitle>
          </DrawerPopup>
        </Drawer>
      </DrawerPopup>
    </Drawer>,
  );
  await settle();
  const trigger = screen.getByRole("button", { name: "Theme" });
  expect(trigger.dataset.slot).toBe("drawer-menu-trigger");
  await click(trigger);
  expect(screen.getByRole("dialog", { name: "Pick a theme" })).toBeTruthy();
});
