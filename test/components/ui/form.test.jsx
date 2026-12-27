import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Form } from "@/components/ui/form";
import {
  Field,
  FieldControl,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { type } from "../../helpers/react";

function Rename({ onFormSubmit, errors }) {
  return (
    <Form
      aria-label="Rename"
      className="grid gap-2"
      errors={errors}
      onFormSubmit={onFormSubmit}
    >
      <Field name="title">
        <FieldLabel>Title</FieldLabel>
        <FieldControl required />
        <FieldError />
      </Field>
      <button type="submit">Save</button>
    </Form>
  );
}

const submit = () =>
  act(async () => {
    fireEvent.submit(screen.getByRole("form", { name: "Rename" }));
  });

test("a form renders with its slot and className", () => {
  render(<Rename />);
  const form = screen.getByRole("form", { name: "Rename" });
  expect(form.tagName).toBe("FORM");
  expect(form.dataset.slot).toBe("form");
  expect(form.className).toBe("grid gap-2");
});

test("submitting hands over the values by field name", async () => {
  const submitted = [];
  render(<Rename onFormSubmit={(values) => submitted.push(values)} />);
  await type(screen.getByLabelText("Title"), "Notes");
  await submit();
  expect(submitted).toEqual([{ title: "Notes" }]);
});

test("an invalid form is not submitted and focuses the bad field", async () => {
  const submitted = [];
  render(<Rename onFormSubmit={(values) => submitted.push(values)} />);
  await submit();
  expect(submitted).toEqual([]);
  const input = screen.getByLabelText("Title");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(document.activeElement).toBe(input);
});

test("errors from outside are shown on their field", () => {
  render(<Rename errors={{ title: "That title is taken" }} />);
  expect(screen.getByText("That title is taken").dataset.slot).toBe(
    "field-error",
  );
  expect(screen.getByLabelText("Title").getAttribute("aria-invalid")).toBe(
    "true",
  );
});
