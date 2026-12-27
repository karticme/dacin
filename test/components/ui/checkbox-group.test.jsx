import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { CheckboxGroup } from "@/components/ui/checkbox-group";
import { Checkbox } from "@/components/ui/checkbox";
import { click } from "../../helpers/react";

const state = () =>
  screen
    .getAllByRole("checkbox")
    .map((box) => [
      box.getAttribute("aria-label"),
      box.getAttribute("aria-checked"),
    ]);

function Kinds(props) {
  return (
    <CheckboxGroup aria-label="Kinds" {...props}>
      <Checkbox aria-label="Photos" value="photos" />
      <Checkbox aria-label="Videos" value="videos" />
    </CheckboxGroup>
  );
}

test("a group is laid out as a column, with className merged", () => {
  render(<Kinds className="gap-1" />);
  const group = screen.getByRole("group", { name: "Kinds" });
  const classes = group.className.split(" ");
  expect(classes).toContain("flex-col");
  expect(classes).toContain("gap-1");
  expect(classes).not.toContain("gap-3");
});

test("an uncontrolled group ticks its default values and reports changes", async () => {
  const changes = [];
  render(
    <Kinds
      defaultValue={["photos"]}
      onValueChange={(value) => changes.push(value)}
    />,
  );
  expect(state()).toEqual([
    ["Photos", "true"],
    ["Videos", "false"],
  ]);
  await click(screen.getByRole("checkbox", { name: "Videos" }));
  expect(changes).toEqual([["photos", "videos"]]);
  expect(state()).toEqual([
    ["Photos", "true"],
    ["Videos", "true"],
  ]);
});

test("a controlled group shows the value it is given", async () => {
  const changes = [];
  const { rerender } = render(
    <Kinds value={[]} onValueChange={(value) => changes.push(value)} />,
  );
  await click(screen.getByRole("checkbox", { name: "Photos" }));
  expect(changes).toEqual([["photos"]]);
  expect(state()[0]).toEqual(["Photos", "false"]);
  rerender(<Kinds value={["videos"]} onValueChange={() => {}} />);
  expect(state()).toEqual([
    ["Photos", "false"],
    ["Videos", "true"],
  ]);
});

test("a parent checkbox ticks every child and turns mixed for some", async () => {
  render(
    <CheckboxGroup
      aria-label="Kinds"
      allValues={["photos", "videos"]}
      defaultValue={[]}
    >
      <Checkbox aria-label="All" parent />
      <Checkbox aria-label="Photos" value="photos" />
      <Checkbox aria-label="Videos" value="videos" />
    </CheckboxGroup>,
  );
  await click(screen.getByRole("checkbox", { name: "All" }));
  expect(state()).toEqual([
    ["All", "true"],
    ["Photos", "true"],
    ["Videos", "true"],
  ]);
  await click(screen.getByRole("checkbox", { name: "Videos" }));
  expect(state()[0]).toEqual(["All", "mixed"]);
});

test("a disabled group disables its checkboxes", async () => {
  render(<Kinds disabled />);
  await click(screen.getByRole("checkbox", { name: "Photos" }));
  expect(state()[0]).toEqual(["Photos", "false"]);
  expect(
    screen.getByRole("group", { name: "Kinds" }).hasAttribute("data-disabled"),
  ).toBe(true);
});
