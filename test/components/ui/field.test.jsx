import { expect, test } from "bun:test";
import { act, render, screen } from "@testing-library/react";
import {
  Field,
  FieldControl,
  FieldDescription,
  FieldError,
  FieldItem,
  FieldLabel,
  FieldValidity,
} from "@/components/ui/field";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { type } from "../../helpers/react";

test("a field labels and describes its control", () => {
  const { container } = render(
    <Field>
      <FieldLabel>Email</FieldLabel>
      <Input placeholder="you@example.com" />
      <FieldDescription>We never share it.</FieldDescription>
    </Field>,
  );
  const input = screen.getByLabelText("Email");
  expect(input.getAttribute("placeholder")).toBe("you@example.com");
  const description = screen.getByText("We never share it.");
  expect(input.getAttribute("aria-describedby")).toContain(description.id);
  expect(
    [...container.querySelectorAll("[data-slot]")]
      .map((el) => el.dataset.slot)
      .filter((slot) => slot.startsWith("field")),
  ).toEqual(["field", "field-label", "field-description"]);
});

test("a required field that is emptied shows its error when it loses focus", async () => {
  render(
    <Field validationMode="onBlur">
      <FieldLabel>Name</FieldLabel>
      <FieldControl required />
      <FieldError match="valueMissing">Enter a name</FieldError>
    </Field>,
  );
  const input = screen.getByLabelText("Name");
  await act(async () => input.focus());
  await type(input, "Kai");
  await type(input, "");
  await act(async () => input.blur());
  const error = screen.getByText("Enter a name");
  expect(error.dataset.slot).toBe("field-error");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  await type(input, "Kai");
  expect(screen.queryByText("Enter a name")).toBeNull();
  expect(input.hasAttribute("aria-invalid")).toBe(false);
});

test("a custom check reports its message through the validity render", async () => {
  render(
    <Field
      validationMode="onChange"
      validate={(value) => (value === "admin" ? "That name is taken" : null)}
    >
      <FieldLabel>User</FieldLabel>
      <FieldControl />
      <FieldError />
      <FieldValidity>
        {(state) => <output>{state.validity.valid ? "ok" : "bad"}</output>}
      </FieldValidity>
    </Field>,
  );
  await type(screen.getByLabelText("User"), "admin");
  expect(screen.getByText("That name is taken")).toBeTruthy();
  expect(screen.getByText("bad")).toBeTruthy();
  await type(screen.getByLabelText("User"), "kai");
  expect(screen.queryByText("That name is taken")).toBeNull();
  expect(screen.getByText("ok")).toBeTruthy();
});

test("a disabled field disables its control and marks its label", () => {
  render(
    <Field disabled>
      <FieldLabel>Locked</FieldLabel>
      <FieldControl />
    </Field>,
  );
  expect(screen.getByLabelText("Locked").disabled).toBe(true);
  expect(screen.getByText("Locked").hasAttribute("data-disabled")).toBe(true);
});

test("a field item labels a checkbox, and className is merged", () => {
  render(
    <Field className="gap-4">
      <FieldItem className="gap-2">
        <Checkbox />
        <FieldLabel>Remember me</FieldLabel>
      </FieldItem>
    </Field>,
  );
  const checkbox = screen.getByRole("checkbox", { name: "Remember me" });
  const item = checkbox.closest('[data-slot="field-item"]');
  expect(item.className.split(" ")).toEqual(["flex", "gap-2"]);
  const field = item.closest('[data-slot="field"]').className.split(" ");
  expect(field).toContain("gap-4");
  expect(field).not.toContain("gap-2");
});
