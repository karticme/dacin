import { createRef } from "react";
import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { Textarea } from "@/components/ui/textarea";
import { type } from "../../helpers/react";

test("is a text box that reports what is typed", async () => {
  const typed = [];
  render(
    <Textarea
      aria-label="Note"
      name="note"
      onChange={(e) => typed.push(e.target.value)}
    />,
  );
  const note = screen.getByRole("textbox", { name: "Note" });
  expect(note.tagName).toBe("TEXTAREA");
  expect(note.dataset.slot).toBe("textarea");
  expect(note.getAttribute("name")).toBe("note");
  await type(note, "Buy milk");
  expect(typed).toEqual(["Buy milk"]);
});

test("the ref reaches the textarea", () => {
  const ref = createRef();
  render(<Textarea aria-label="Note" ref={ref} />);
  expect(ref.current).toBe(screen.getByRole("textbox", { name: "Note" }));
});

test("a default value, id and disabled state reach the textarea", () => {
  render(<Textarea aria-label="Note" id="n1" defaultValue="Hi" disabled />);
  const note = screen.getByRole("textbox", { name: "Note" });
  expect(note.value).toBe("Hi");
  expect(note.id).toBe("n1");
  expect(note.disabled).toBe(true);
});

test("the size changes the box and the frame knows it", () => {
  render(<Textarea aria-label="Note" size="sm" className="w-60" />);
  const note = screen.getByRole("textbox", { name: "Note" });
  const frame = note.closest("[data-slot=textarea-control]");
  expect(frame.dataset.size).toBe("sm");
  expect(frame.classList.contains("w-60")).toBe(true);
  expect(note.classList.contains("min-h-16.5")).toBe(true);
});

test("unstyled drops the frame's look but keeps the given classes", () => {
  const { rerender } = render(<Textarea aria-label="Note" unstyled />);
  const frame = () =>
    screen.getByRole("textbox").closest("[data-slot=textarea-control]");
  expect(frame().getAttribute("class")).toBeNull();
  rerender(<Textarea aria-label="Note" unstyled className="p-0" />);
  expect(frame().getAttribute("class")).toBe("p-0");
});
