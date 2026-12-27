import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  ToggleGroup,
  ToggleGroupItem,
  ToggleGroupSeparator,
} from "@/components/ui/toggle-group";
import { click, settle } from "../../helpers/react";

function Views(props) {
  return (
    <ToggleGroup aria-label="View" {...props}>
      <ToggleGroupItem value="grid">Grid</ToggleGroupItem>
      <ToggleGroupSeparator />
      <ToggleGroupItem value="list">List</ToggleGroupItem>
    </ToggleGroup>
  );
}

const button = (name) => screen.getByRole("button", { name });

test("picks one item at a time by default", async () => {
  const changes = [];
  render(
    <Views defaultValue={["grid"]} onValueChange={(v) => changes.push(v)} />,
  );
  expect(screen.getByRole("group", { name: "View" }).dataset.slot).toBe(
    "toggle-group",
  );
  expect(button("Grid").getAttribute("aria-pressed")).toBe("true");
  await click(button("List"));
  expect(changes).toEqual([["list"]]);
  expect(button("List").getAttribute("aria-pressed")).toBe("true");
  expect(button("Grid").getAttribute("aria-pressed")).toBe("false");
});

test("can keep several items pressed", async () => {
  const changes = [];
  render(<Views multiple onValueChange={(v) => changes.push(v)} />);
  await click(button("Grid"));
  await click(button("List"));
  expect(changes.at(-1)).toEqual(["grid", "list"]);
});

test("arrow keys move focus between the items", async () => {
  render(<Views />);
  act(() => button("Grid").focus());
  await act(async () =>
    fireEvent.keyDown(button("Grid"), { key: "ArrowRight" }),
  );
  await settle();
  expect(document.activeElement).toBe(button("List"));
});

test("items take the group's size and variant", () => {
  render(<Views size="sm" variant="outline" className="w-full" />);
  const group = screen.getByRole("group", { name: "View" });
  expect(group.dataset.variant).toBe("outline");
  expect(group.classList.contains("w-full")).toBe(true);
  for (const name of ["Grid", "List"]) {
    expect(button(name).dataset.size).toBe("sm");
    expect(button(name).dataset.variant).toBe("outline");
    expect(button(name).classList.contains("h-8")).toBe(true);
  }
});

test("an item keeps its own size and variant where the group sets none", () => {
  render(
    <ToggleGroup aria-label="View">
      <ToggleGroupItem value="grid" size="sm" variant="outline">
        Grid
      </ToggleGroupItem>
      <ToggleGroupItem value="list">List</ToggleGroupItem>
    </ToggleGroup>,
  );
  expect(button("Grid").dataset.size).toBe("sm");
  expect(button("Grid").dataset.variant).toBe("outline");
  expect(button("Grid").classList.contains("h-8")).toBe(true);
  expect(button("List").dataset.size).toBe("default");
  expect(button("List").dataset.variant).toBe("default");
  expect(screen.getByRole("group").dataset.variant).toBe("default");
});

test("the separator stands vertically between items by default", () => {
  render(<Views />);
  expect(screen.getByRole("separator").dataset.orientation).toBe("vertical");
});

test("a vertical group says so", () => {
  render(<Views orientation="vertical" />);
  expect(screen.getByRole("group").dataset.orientation).toBe("vertical");
});
