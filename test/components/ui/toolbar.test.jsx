import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarInput,
  ToolbarLink,
  ToolbarSeparator,
} from "@/components/ui/toolbar";
import { click, settle } from "../../helpers/react";

function Bar({ onCut }) {
  return (
    <Toolbar aria-label="Edit" className="w-full">
      <ToolbarGroup aria-label="Clipboard">
        <ToolbarButton onClick={onCut}>Cut</ToolbarButton>
        <ToolbarButton>Copy</ToolbarButton>
      </ToolbarGroup>
      <ToolbarSeparator />
      <ToolbarLink href="#help">Help</ToolbarLink>
      <ToolbarInput aria-label="Search" defaultValue="" />
    </Toolbar>
  );
}

test("is a toolbar of buttons, a link and an input", async () => {
  const cut = [];
  render(<Bar onCut={() => cut.push(1)} />);
  const toolbar = screen.getByRole("toolbar", { name: "Edit" });
  expect(toolbar.dataset.slot).toBe("toolbar");
  expect(toolbar.classList.contains("w-full")).toBe(true);
  expect(screen.getByRole("group", { name: "Clipboard" }).dataset.slot).toBe(
    "toolbar-group",
  );
  expect(screen.getByRole("separator").dataset.slot).toBe("toolbar-separator");
  expect(screen.getByRole("link", { name: "Help" }).dataset.slot).toBe(
    "toolbar-link",
  );
  expect(screen.getByRole("textbox", { name: "Search" }).dataset.slot).toBe(
    "toolbar-input",
  );
  await click(screen.getByRole("button", { name: "Cut" }));
  expect(cut).toEqual([1]);
});

test("arrow keys move focus along the toolbar", async () => {
  render(<Bar />);
  const cut = screen.getByRole("button", { name: "Cut" });
  act(() => cut.focus());
  await act(async () => fireEvent.keyDown(cut, { key: "ArrowRight" }));
  await settle();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Copy" }),
  );
});

test("only one item is in the tab order", () => {
  render(<Bar />);
  const tabbable = [
    ...screen.getAllByRole("button"),
    screen.getByRole("link"),
    screen.getByRole("textbox"),
  ].filter((el) => el.tabIndex === 0);
  expect(tabbable).toHaveLength(1);
});
