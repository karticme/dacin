import { expect, test } from "bun:test";
import { render, screen, within } from "@testing-library/react";
import {
  Command,
  CommandCollection,
  CommandDialog,
  CommandDialogPopup,
  CommandDialogTrigger,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandPanel,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { click, settle } from "../../helpers/react";
import { choose, press, typeText } from "../../helpers/ui-a-typing";

const groups = [
  { value: "Files", items: ["New folder", "Upload file"] },
  { value: "View", items: ["Toggle sidebar"] },
];

function Palette({ onRun = () => {}, ...props }) {
  return (
    <CommandDialog {...props}>
      <CommandDialogTrigger>Search</CommandDialogTrigger>
      <CommandDialogPopup aria-label="Command palette">
        <Command items={groups}>
          <CommandInput placeholder="Type a command" />
          <CommandPanel>
            <CommandEmpty>No commands.</CommandEmpty>
            <CommandList>
              {(group) => (
                <CommandGroup key={group.value} items={group.items}>
                  <CommandGroupLabel>{group.value}</CommandGroupLabel>
                  <CommandCollection>
                    {(name) => (
                      <CommandItem
                        key={name}
                        value={name}
                        onClick={() => onRun(name)}
                      >
                        {name}
                        {name === "New folder" && (
                          <CommandShortcut>⌘N</CommandShortcut>
                        )}
                      </CommandItem>
                    )}
                  </CommandCollection>
                  <CommandSeparator />
                </CommandGroup>
              )}
            </CommandList>
          </CommandPanel>
          <CommandFooter>Enter to run</CommandFooter>
        </Command>
      </CommandDialogPopup>
    </CommandDialog>
  );
}

const open = () => click(screen.getByRole("button", { name: "Search" }));
const input = () => screen.getByPlaceholderText("Type a command");
const options = () =>
  screen
    .queryAllByRole("option")
    .map((option) => option.firstChild.textContent);

test("the trigger opens a palette with the search focused and every command listed", async () => {
  render(<Palette />);
  expect(screen.getByRole("button", { name: "Search" }).dataset.slot).toBe(
    "command-dialog-trigger",
  );
  await open();
  const dialog = screen.getByRole("dialog", { name: "Command palette" });
  expect(dialog.dataset.slot).toBe("command-dialog-popup");
  expect(document.activeElement).toBe(input());
  expect(input().parentElement.dataset.size).toBe("lg");
  expect(
    document.querySelector('[data-slot="autocomplete-start-addon"] svg'),
  ).not.toBeNull();
  expect(screen.getByRole("listbox").dataset.slot).toBe("command-list");
  expect(options()).toEqual(["New folder", "Upload file", "Toggle sidebar"]);
  for (const slot of [
    "command-dialog-backdrop",
    "command-dialog-viewport",
    "command-group",
    "command-group-label",
    "command-item",
    "command-separator",
    "command-footer",
  ]) {
    expect(document.querySelector(`[data-slot="${slot}"]`)).not.toBeNull();
  }
  expect(screen.getByText("⌘N").dataset.slot).toBe("command-shortcut");
});

test("the first command is highlighted from the start", async () => {
  render(<Palette />);
  await open();
  const highlighted = screen
    .getAllByRole("option")
    .filter((option) => option.hasAttribute("data-highlighted"));
  expect(highlighted.map((option) => option.firstChild.textContent)).toEqual([
    "New folder",
  ]);
});

test("typing filters the commands and groups", async () => {
  render(<Palette />);
  await open();
  await typeText(input(), "side");
  expect(options()).toEqual(["Toggle sidebar"]);
  expect(screen.queryByRole("group", { name: "Files" })).toBeNull();
  expect(
    within(screen.getByRole("group", { name: "View" })).getAllByRole("option"),
  ).toHaveLength(1);
});

test("the empty message shows when no command matches", async () => {
  render(<Palette />);
  await open();
  await typeText(input(), "zzz");
  expect(options()).toEqual([]);
  expect(screen.getByText(/No commands\./).dataset.slot).toBe("command-empty");
});

test("arrow keys move the highlight and Enter runs the command", async () => {
  const ran = [];
  render(<Palette onRun={(name) => ran.push(name)} />);
  await open();
  await press("ArrowDown");
  const highlighted = screen
    .getAllByRole("option")
    .find((option) => option.hasAttribute("data-highlighted"));
  expect(highlighted.textContent).toBe("Upload file");
  await press("Enter");
  await settle();
  expect(ran).toEqual(["Upload file"]);
});

test("clicking a command runs it", async () => {
  const ran = [];
  render(<Palette onRun={(name) => ran.push(name)} />);
  await open();
  await choose(screen.getByRole("option", { name: "Toggle sidebar" }));
  expect(ran).toEqual(["Toggle sidebar"]);
});

test("Escape closes the palette", async () => {
  const changes = [];
  render(<Palette onOpenChange={(open) => changes.push(open)} />);
  await open();
  await press("Escape");
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(changes).toEqual([true, false]);
});

test("a command list works without a dialog", async () => {
  render(
    <Command items={["Copy", "Paste"]}>
      <CommandInput aria-label="Find" />
      <CommandList>
        {(name) => (
          <CommandItem key={name} value={name} className="font-mono">
            {name}
          </CommandItem>
        )}
      </CommandList>
    </Command>,
  );
  await settle();
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
    "Copy",
    "Paste",
  ]);
  const copy = screen.getByRole("option", { name: "Copy" });
  expect(copy.className.split(" ")).toContain("font-mono");
  expect(copy.className.split(" ")).toContain("py-1.5");
  expect(document.activeElement).toBe(
    screen.getByRole("combobox", { name: "Find" }),
  );
});
