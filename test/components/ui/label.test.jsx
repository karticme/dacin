import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { Label } from "@/components/ui/label";

test("a label names the control it points to", () => {
  render(
    <>
      <Label htmlFor="name">Folder name</Label>
      <input id="name" />
    </>,
  );
  const label = screen.getByText("Folder name");
  expect(label.tagName).toBe("LABEL");
  expect(label.dataset.slot).toBe("label");
  expect(screen.getByLabelText("Folder name").id).toBe("name");
});

test("className is merged and the label can render as another element", () => {
  render(
    <Label render={<span />} className="font-bold">
      Size
    </Label>,
  );
  const label = screen.getByText("Size");
  expect(label.tagName).toBe("SPAN");
  expect(label.dataset.slot).toBe("label");
  expect(label.className.split(" ")).toContain("font-bold");
  expect(label.className.split(" ")).not.toContain("font-medium");
});
