import { expect, test } from "bun:test";
import { act, render, screen, within } from "@testing-library/react";
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxCollection,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxGroupLabel,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxSeparator,
  ComboboxTrigger,
  ComboboxValue,
} from "@/components/ui/combobox";
import { click } from "../../helpers/react";
import { choose, press, typeText } from "../../helpers/ui-a-typing";

const fruits = ["Apple", "Banana", "Cherry"];

function Fruit({ inputProps, ...props }) {
  return (
    <Combobox items={fruits} {...props}>
      <ComboboxInput aria-label="Fruit" {...inputProps} />
      <ComboboxPopup>
        <ComboboxEmpty>No fruit found.</ComboboxEmpty>
        <ComboboxList>
          {(fruit) => (
            <ComboboxItem key={fruit} value={fruit}>
              {fruit}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}

const input = () => screen.getByRole("combobox", { name: "Fruit" });
const options = () =>
  screen.queryAllByRole("option").map((option) => option.textContent);

async function focusAndType(value) {
  await act(async () => input().focus());
  await typeText(input(), value);
}

test("the input comes with a trigger button and no list until asked", () => {
  const { container } = render(<Fruit />);
  expect(input().dataset.slot).toBe("combobox-input");
  expect(input().getAttribute("aria-expanded")).toBe("false");
  expect(
    container.querySelector('[data-slot="combobox-input-group"]'),
  ).not.toBeNull();
  const trigger = container.querySelector('[data-slot="combobox-trigger"]');
  expect(trigger.getAttribute("aria-haspopup")).toBe("listbox");
  expect(container.querySelector('[data-slot="combobox-clear"]')).toBeNull();
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("the trigger, clear button, addon and size can be configured", () => {
  const { container } = render(
    <Fruit
      defaultValue="Apple"
      inputProps={{
        showTrigger: false,
        showClear: true,
        startAddon: <svg data-testid="icon" />,
        size: "sm",
      }}
    />,
  );
  expect(container.querySelector('[data-slot="combobox-trigger"]')).toBeNull();
  expect(
    container.querySelector('[data-slot="combobox-clear"]'),
  ).not.toBeNull();
  const addon = container.querySelector('[data-slot="combobox-start-addon"]');
  expect(addon.getAttribute("aria-hidden")).toBe("true");
  expect(within(addon).getByTestId("icon")).toBeTruthy();
  expect(input().parentElement.dataset.size).toBe("sm");
});

test("typing opens the list and filters it", async () => {
  render(<Fruit />);
  await focusAndType("an");
  expect(input().getAttribute("aria-expanded")).toBe("true");
  const list = screen.getByRole("listbox");
  expect(list.dataset.slot).toBe("combobox-list");
  expect(options()).toEqual(["Banana"]);
  expect(screen.getByRole("option", { name: "Banana" }).dataset.slot).toBe(
    "combobox-item",
  );
});

test("the empty message shows when nothing matches", async () => {
  render(<Fruit />);
  await focusAndType("kiwi");
  expect(options()).toEqual([]);
  const empty = screen.getByText(/No fruit found\./);
  expect(empty.dataset.slot).toBe("combobox-empty");
  expect(empty.getAttribute("role")).toBe("status");
});

test("choosing an option selects it, fills the input and closes the list", async () => {
  const values = [];
  render(<Fruit onValueChange={(value) => values.push(value)} />);
  await focusAndType("ch");
  await choose(screen.getByRole("option", { name: "Cherry" }));
  expect(values).toEqual(["Cherry"]);
  expect(input().value).toBe("Cherry");
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("the trigger opens the whole list and marks the chosen option", async () => {
  const { container } = render(<Fruit defaultValue="Banana" />);
  await click(container.querySelector('[data-slot="combobox-trigger"]'));
  expect(options()).toEqual(["Apple", "Banana", "Cherry"]);
  const banana = screen.getByRole("option", { name: "Banana" });
  expect(banana.getAttribute("aria-selected")).toBe("true");
  expect(banana.querySelector("svg")).not.toBeNull();
  expect(
    screen.getByRole("option", { name: "Apple" }).querySelector("svg"),
  ).toBeNull();
});

test("arrow keys move through the options and Enter picks one", async () => {
  const values = [];
  render(<Fruit onValueChange={(value) => values.push(value)} />);
  await act(async () => input().focus());
  await press("ArrowDown");
  expect(screen.getByRole("listbox")).toBeTruthy();
  await press("ArrowDown");
  await press("ArrowDown");
  const highlighted = screen
    .getAllByRole("option")
    .filter((option) => option.hasAttribute("data-highlighted"))
    .map((option) => option.textContent);
  expect(highlighted).toHaveLength(1);
  await press("Enter");
  expect(values).toEqual(highlighted);
  expect(input().value).toBe(highlighted[0]);
});

test("Escape closes the list", async () => {
  render(<Fruit />);
  await focusAndType("a");
  expect(screen.getByRole("listbox")).toBeTruthy();
  await press("Escape");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(input().getAttribute("aria-expanded")).toBe("false");
});

test("a controlled combobox shows the value it is given", () => {
  const { rerender } = render(<Fruit value="Apple" onValueChange={() => {}} />);
  expect(input().value).toBe("Apple");
  rerender(<Fruit value="Cherry" onValueChange={() => {}} />);
  expect(input().value).toBe("Cherry");
});

test("the clear button empties the selection", async () => {
  const values = [];
  const { container } = render(
    <Fruit
      defaultValue="Apple"
      inputProps={{ showClear: true }}
      onValueChange={(value) => values.push(value)}
    />,
  );
  await click(container.querySelector('[data-slot="combobox-clear"]'));
  expect(values).toEqual([null]);
  expect(input().value).toBe("");
});

test("a button can show the chosen value, with the search inside the popup", async () => {
  render(
    <Combobox items={fruits} defaultValue="Banana">
      <ComboboxTrigger aria-label="Pick fruit">
        <ComboboxValue />
      </ComboboxTrigger>
      <ComboboxPopup aria-label="Fruits">
        <ComboboxInput aria-label="Search" showTrigger={false} />
        <ComboboxList>
          {(fruit) => (
            <ComboboxItem key={fruit} value={fruit}>
              {fruit}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>,
  );
  const trigger = screen.getByRole("combobox", { name: "Pick fruit" });
  expect(trigger.textContent).toBe("Banana");
  await click(trigger);
  await choose(screen.getByRole("option", { name: "Cherry" }));
  expect(trigger.textContent).toBe("Cherry");
});

test("grouped items show their labels and separators", async () => {
  const groups = [
    { value: "Fruit", items: ["Apple", "Pear"] },
    { value: "Vegetables", items: ["Leek"] },
  ];
  const { container } = render(
    <Combobox items={groups}>
      <ComboboxInput aria-label="Food" />
      <ComboboxPopup>
        <ComboboxList>
          {(group) => (
            <ComboboxGroup key={group.value} items={group.items}>
              <ComboboxGroupLabel>{group.value}</ComboboxGroupLabel>
              <ComboboxCollection>
                {(food) => (
                  <ComboboxItem key={food} value={food}>
                    {food}
                  </ComboboxItem>
                )}
              </ComboboxCollection>
              <ComboboxSeparator />
            </ComboboxGroup>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>,
  );
  await click(container.querySelector('[data-slot="combobox-trigger"]'));
  const fruit = screen.getByRole("group", { name: "Fruit" });
  expect(fruit.dataset.slot).toBe("combobox-group");
  expect(
    within(fruit)
      .getAllByRole("option")
      .map((o) => o.textContent),
  ).toEqual(["Apple", "Pear"]);
  expect(screen.getByText("Vegetables").dataset.slot).toBe(
    "combobox-group-label",
  );
  expect(
    document.querySelectorAll('[data-slot="combobox-separator"]'),
  ).toHaveLength(2);
});

test("a multiple combobox shows each choice as a removable chip", async () => {
  const values = [];
  render(
    <Combobox
      items={fruits}
      multiple
      onValueChange={(value) => values.push(value)}
    >
      <ComboboxChips>
        <ComboboxValue>
          {(chosen) =>
            chosen.map((fruit) => (
              <ComboboxChip
                key={fruit}
                removeProps={{ "aria-label": `Remove ${fruit}` }}
              >
                {fruit}
              </ComboboxChip>
            ))
          }
        </ComboboxValue>
        <ComboboxChipsInput aria-label="Fruits" />
      </ComboboxChips>
      <ComboboxPopup>
        <ComboboxList>
          {(fruit) => (
            <ComboboxItem key={fruit} value={fruit}>
              {fruit}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>,
  );
  const chipsInput = screen.getByRole("combobox", { name: "Fruits" });
  expect(chipsInput.dataset.slot).toBe("combobox-chips-input");
  await act(async () => chipsInput.focus());
  await typeText(chipsInput, "app");
  await choose(screen.getByRole("option", { name: "Apple" }));
  await typeText(chipsInput, "ch");
  await choose(screen.getByRole("option", { name: "Cherry" }));
  expect(values.at(-1)).toEqual(["Apple", "Cherry"]);
  const chips = document.querySelectorAll('[data-slot="combobox-chip"]');
  expect([...chips].map((chip) => chip.textContent)).toEqual([
    "Apple",
    "Cherry",
  ]);
  await click(screen.getByRole("button", { name: "Remove Apple" }));
  expect(values.at(-1)).toEqual(["Cherry"]);
  expect(
    [...document.querySelectorAll('[data-slot="combobox-chip"]')].map(
      (chip) => chip.textContent,
    ),
  ).toEqual(["Cherry"]);
});
