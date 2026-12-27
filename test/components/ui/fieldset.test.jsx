import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { Fieldset, FieldsetLegend } from "@/components/ui/fieldset";
import { Field, FieldControl, FieldLabel } from "@/components/ui/field";

function Address(props) {
  return (
    <Fieldset {...props}>
      <FieldsetLegend className="text-lg">Address</FieldsetLegend>
      <Field>
        <FieldLabel>Street</FieldLabel>
        <FieldControl />
      </Field>
    </Fieldset>
  );
}

test("a fieldset is a group named by its legend", () => {
  render(<Address className="space-y-2" />);
  const fieldset = screen.getByRole("group", { name: "Address" });
  expect(fieldset.dataset.slot).toBe("fieldset");
  expect(fieldset.className).toBe("space-y-2");
  const legend = screen.getByText("Address");
  expect(legend.dataset.slot).toBe("fieldset-legend");
  expect(legend.className.split(" ")).toEqual([
    "font-semibold",
    "text-foreground",
    "text-lg",
  ]);
});

test("a disabled fieldset disables the fields inside it", () => {
  render(<Address disabled />);
  expect(screen.getByLabelText("Street").disabled).toBe(true);
  expect(
    screen
      .getByRole("group", { name: "Address" })
      .hasAttribute("data-disabled"),
  ).toBe(true);
});
