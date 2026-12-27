import { expect, test } from "bun:test";
import { act, render, screen, within } from "@testing-library/react";
import {
  Autocomplete,
  AutocompleteClear,
  AutocompleteCollection,
  AutocompleteEmpty,
  AutocompleteGroup,
  AutocompleteGroupLabel,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  AutocompletePopup,
  AutocompleteSeparator,
  AutocompleteStatus,
} from "@/components/ui/autocomplete";
import { click } from "../../helpers/react";
import { choose, press, typeText } from "../../helpers/ui-a-typing";

const tags = ["work", "family", "travel", "taxes"];

function Tags({ inputProps, ...props }) {
  return (
    <Autocomplete items={tags} {...props}>
      <AutocompleteInput aria-label="Tag" {...inputProps} />
      <AutocompletePopup>
        <AutocompleteEmpty>No tags found.</AutocompleteEmpty>
        <AutocompleteList>
          {(tag) => (
            <AutocompleteItem key={tag} value={tag}>
              {tag}
            </AutocompleteItem>
          )}
        </AutocompleteList>
      </AutocompletePopup>
    </Autocomplete>
  );
}

const input = () => screen.getByRole("combobox", { name: "Tag" });
const options = () =>
  screen.queryAllByRole("option").map((option) => option.textContent);

async function focusAndType(value) {
  await act(async () => input().focus());
  await typeText(input(), value);
}

test("the input has no trigger or clear button unless asked", () => {
  const { container } = render(<Tags defaultValue="work" />);
  expect(input().dataset.slot).toBe("autocomplete-input");
  expect(
    container.querySelector('[data-slot="autocomplete-input-group"]'),
  ).not.toBeNull();
  expect(
    container.querySelector('[data-slot="autocomplete-trigger"]'),
  ).toBeNull();
  expect(
    container.querySelector('[data-slot="autocomplete-clear"]'),
  ).toBeNull();
});

test("the trigger, clear button, addon and size can be added", () => {
  const { container } = render(
    <Tags
      defaultValue="work"
      inputProps={{
        showTrigger: true,
        showClear: true,
        size: "sm",
        startAddon: <svg data-testid="icon" />,
      }}
    />,
  );
  expect(
    container.querySelector('[data-slot="autocomplete-trigger"]'),
  ).not.toBeNull();
  expect(
    container.querySelector('[data-slot="autocomplete-clear"]'),
  ).not.toBeNull();
  const addon = container.querySelector(
    '[data-slot="autocomplete-start-addon"]',
  );
  expect(addon.getAttribute("aria-hidden")).toBe("true");
  expect(within(addon).getByTestId("icon")).toBeTruthy();
  expect(input().parentElement.dataset.size).toBe("sm");
});

test("typing shows matching suggestions", async () => {
  render(<Tags />);
  await focusAndType("ta");
  expect(screen.getByRole("listbox").dataset.slot).toBe("autocomplete-list");
  expect(options()).toEqual(["taxes"]);
  expect(screen.getByRole("option", { name: "taxes" }).dataset.slot).toBe(
    "autocomplete-item",
  );
});

test("the empty message shows when nothing matches", async () => {
  render(<Tags />);
  await focusAndType("zzz");
  expect(options()).toEqual([]);
  expect(screen.getByText(/No tags found\./).dataset.slot).toBe(
    "autocomplete-empty",
  );
});

test("choosing a suggestion puts it in the input", async () => {
  const values = [];
  render(<Tags onValueChange={(value) => values.push(value)} />);
  await focusAndType("fa");
  await choose(screen.getByRole("option", { name: "family" }));
  expect(input().value).toBe("family");
  expect(values).toEqual(["fa", "family"]);
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("the input keeps free text that matches no suggestion", async () => {
  render(<Tags />);
  await focusAndType("receipts");
  await press("Escape");
  expect(input().value).toBe("receipts");
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("arrow keys highlight a suggestion and Enter takes it", async () => {
  render(<Tags />);
  await focusAndType("t");
  await press("ArrowDown");
  const highlighted = screen
    .getAllByRole("option")
    .filter((option) => option.hasAttribute("data-highlighted"));
  expect(highlighted).toHaveLength(1);
  await press("Enter");
  expect(input().value).toBe(highlighted[0].textContent);
});

test("the trigger opens all suggestions and the clear button empties the input", async () => {
  const { container } = render(
    <Tags
      defaultValue="work"
      inputProps={{ showTrigger: true, showClear: true }}
    />,
  );
  await click(container.querySelector('[data-slot="autocomplete-trigger"]'));
  expect(options()).toEqual(["work"]);
  await click(container.querySelector('[data-slot="autocomplete-clear"]'));
  expect(input().value).toBe("");
});

test("a controlled autocomplete shows the text it is given", () => {
  const { rerender } = render(<Tags value="tr" onValueChange={() => {}} />);
  expect(input().value).toBe("tr");
  rerender(<Tags value="travel" onValueChange={() => {}} />);
  expect(input().value).toBe("travel");
});

test("groups, labels, separators and status render with their slots", async () => {
  const groups = [
    { value: "Recent", items: ["taxes"] },
    { value: "All", items: ["family", "travel"] },
  ];
  render(
    <Autocomplete items={groups}>
      <AutocompleteInput aria-label="Tag" />
      <AutocompletePopup>
        <AutocompleteStatus>2 groups</AutocompleteStatus>
        <AutocompleteList>
          {(group) => (
            <AutocompleteGroup key={group.value} items={group.items}>
              <AutocompleteGroupLabel>{group.value}</AutocompleteGroupLabel>
              <AutocompleteCollection>
                {(tag) => (
                  <AutocompleteItem key={tag} value={tag}>
                    {tag}
                  </AutocompleteItem>
                )}
              </AutocompleteCollection>
              <AutocompleteSeparator />
            </AutocompleteGroup>
          )}
        </AutocompleteList>
        <AutocompleteClear aria-label="Clear tag" />
      </AutocompletePopup>
    </Autocomplete>,
  );
  await focusAndType("a");
  const all = screen.getByRole("group", { name: "All" });
  expect(all.dataset.slot).toBe("autocomplete-group");
  expect(
    within(all)
      .getAllByRole("option")
      .map((o) => o.textContent),
  ).toEqual(["family", "travel"]);
  expect(screen.getByText("Recent").dataset.slot).toBe(
    "autocomplete-group-label",
  );
  expect(
    document.querySelectorAll('[data-slot="autocomplete-separator"]').length,
  ).toBeGreaterThan(0);
  expect(screen.getByText(/2 groups/).dataset.slot).toBe("autocomplete-status");
});
