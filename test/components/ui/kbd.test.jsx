import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { Kbd, KbdGroup } from "@/components/ui/kbd";

test("keys render as kbd elements inside a kbd group", () => {
  render(
    <KbdGroup data-testid="group">
      <Kbd>⌘</Kbd>
      <Kbd>K</Kbd>
    </KbdGroup>,
  );
  const group = screen.getByTestId("group");
  expect(group.tagName).toBe("KBD");
  expect(group.dataset.slot).toBe("kbd-group");
  const key = screen.getByText("K");
  expect(key.tagName).toBe("KBD");
  expect(key.dataset.slot).toBe("kbd");
  expect(group.textContent).toBe("⌘K");
});

test("className is merged into a key", () => {
  render(<Kbd className="h-6 uppercase">esc</Kbd>);
  const classes = screen.getByText("esc").className.split(" ");
  expect(classes).toContain("uppercase");
  expect(classes).toContain("h-6");
  expect(classes).not.toContain("h-5");
});
