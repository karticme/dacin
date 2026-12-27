import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { click, settle } from "../../helpers/react";

function Settings({ listProps, ...props }) {
  return (
    <Tabs defaultValue="general" {...props}>
      <TabsList {...listProps}>
        <TabsTab value="general">General</TabsTab>
        <TabsTab value="storage">Storage</TabsTab>
      </TabsList>
      <TabsPanel value="general">General settings</TabsPanel>
      <TabsPanel value="storage">Storage settings</TabsPanel>
    </Tabs>
  );
}

const tab = (name) => screen.getByRole("tab", { name });

test("shows the panel of the selected tab", async () => {
  const changes = [];
  render(<Settings onValueChange={(v) => changes.push(v)} />);
  expect(screen.getByRole("tablist").dataset.slot).toBe("tabs-list");
  expect(tab("General").getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("tabpanel").textContent).toBe("General settings");

  await click(tab("Storage"));
  expect(changes).toEqual(["storage"]);
  expect(tab("Storage").getAttribute("aria-selected")).toBe("true");
  const panel = screen.getByRole("tabpanel");
  expect(panel.textContent).toBe("Storage settings");
  expect(panel.dataset.slot).toBe("tabs-content");
  expect(panel.getAttribute("aria-labelledby")).toBe(tab("Storage").id);
});

test("arrow keys move between tabs", async () => {
  render(<Settings />);
  act(() => tab("General").focus());
  await act(async () =>
    fireEvent.keyDown(tab("General"), { key: "ArrowRight" }),
  );
  await settle();
  expect(document.activeElement).toBe(tab("Storage"));
});

test("a controlled tabs only shows the tab it is given", async () => {
  const changes = [];
  render(<Settings value="general" onValueChange={(v) => changes.push(v)} />);
  await click(tab("Storage"));
  expect(changes).toEqual(["storage"]);
  expect(tab("General").getAttribute("aria-selected")).toBe("true");
});

test("the list passes its size to the tabs, and a tab can override it", () => {
  render(
    <Tabs defaultValue="a">
      <TabsList size="sm">
        <TabsTab value="a">A</TabsTab>
        <TabsTab value="b" size="lg">
          B
        </TabsTab>
      </TabsList>
    </Tabs>,
  );
  expect(tab("A").dataset.size).toBe("sm");
  expect(tab("A").classList.contains("h-7.5")).toBe(true);
  expect(tab("B").dataset.size).toBe("lg");
  expect(tab("B").classList.contains("h-9.5")).toBe(true);
});

test("the underline variant draws a line under the tab instead of a pill", () => {
  const { container } = render(
    <Settings listProps={{ variant: "underline", className: "w-full" }} />,
  );
  const list = screen.getByRole("tablist");
  expect(list.classList.contains("bg-muted")).toBe(false);
  expect(list.classList.contains("w-full")).toBe(true);
  const indicator = container.querySelector("[data-slot=tab-indicator]");
  expect(indicator.classList.contains("bg-primary")).toBe(true);
});

test("vertical tabs say so", () => {
  render(<Settings orientation="vertical" />);
  expect(screen.getByRole("tablist").getAttribute("aria-orientation")).toBe(
    "vertical",
  );
});
