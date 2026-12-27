import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/ui/segmented-control";
import { settle } from "../../helpers/react";

function Views({ current, ...props }) {
  return (
    <SegmentedControl aria-label="View" role="group" {...props}>
      <SegmentedControlItem
        aria-current={current === "grid" ? "page" : undefined}
      >
        Grid
      </SegmentedControlItem>
      <SegmentedControlItem
        size="lg"
        aria-current={current === "list" ? "page" : undefined}
      >
        List
      </SegmentedControlItem>
    </SegmentedControl>
  );
}

const indicator = (container) =>
  container.querySelector("[data-slot=segmented-control-indicator]");

// happy-dom has no layout, so give an item the box a browser would.
function place(element, { left, top, width, height }) {
  for (const [key, value] of Object.entries({
    offsetLeft: left,
    offsetTop: top,
    offsetWidth: width,
    offsetHeight: height,
  })) {
    Object.defineProperty(element, key, { configurable: true, value });
  }
  element.getBoundingClientRect = () => ({ left, top, width, height });
}

test("items are buttons that take the control's size unless they set their own", () => {
  render(<Views size="sm" className="w-full" />);
  const control = screen.getByRole("group", { name: "View" });
  expect(control.dataset.slot).toBe("segmented-control");
  expect(control.dataset.size).toBe("sm");
  expect(control.classList.contains("w-full")).toBe(true);
  const grid = screen.getByRole("button", { name: "Grid" });
  const list = screen.getByRole("button", { name: "List" });
  expect(grid.getAttribute("type")).toBe("button");
  expect(grid.dataset.size).toBe("sm");
  expect(grid.classList.contains("h-7.5")).toBe(true);
  expect(list.dataset.size).toBe("lg");
  expect(list.classList.contains("h-9.5")).toBe(true);
});

test("the sliding indicator is hidden while no item is active", async () => {
  const { container } = render(<Views />);
  await settle();
  const pill = indicator(container);
  expect(pill.hidden).toBe(true);
  expect(pill.getAttribute("aria-hidden")).toBe("true");
});

test("the indicator moves under the item that becomes active", async () => {
  const { container, rerender } = render(<Views />);
  await settle();
  place(screen.getByRole("button", { name: "List" }), {
    left: 40,
    top: 2,
    width: 60,
    height: 28,
  });
  rerender(<Views current="list" />);
  await settle();
  const pill = indicator(container);
  expect(pill.hidden).toBe(false);
  expect(pill.style.getPropertyValue("--active-item-left")).toBe("40px");
  expect(pill.style.getPropertyValue("--active-item-top")).toBe("2px");
  expect(pill.style.getPropertyValue("--active-item-width")).toBe("60px");
  expect(pill.style.getPropertyValue("--active-item-height")).toBe("28px");

  rerender(<Views />);
  await settle();
  expect(pill.hidden).toBe(true);
});

test("an item can render as a link without a button type", () => {
  render(
    <SegmentedControl>
      <SegmentedControlItem render={<a href="#files" />}>
        Files
      </SegmentedControlItem>
    </SegmentedControl>,
  );
  const link = screen.getByRole("link", { name: "Files" });
  expect(link.getAttribute("type")).toBeNull();
  expect(link.dataset.slot).toBe("segmented-control-item");
});
