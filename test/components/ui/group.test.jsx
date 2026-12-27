import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import {
  ButtonGroup,
  ButtonGroupSeparator,
  ButtonGroupText,
  Group,
  GroupSeparator,
  GroupText,
  groupVariants,
} from "@/components/ui/group";

test("a group is a labelled group with its slot", () => {
  render(
    <Group aria-label="Zoom">
      <button>-</button>
      <GroupText>100%</GroupText>
      <button>+</button>
    </Group>,
  );
  const group = screen.getByRole("group", { name: "Zoom" });
  expect(group.dataset.slot).toBe("group");
  expect(group.className).toContain("w-fit");
  expect(group.hasAttribute("data-orientation")).toBe(false);
  expect(screen.getByText("100%").dataset.slot).toBe("group-text");
});

test("orientation changes the layout and is exposed on the group", () => {
  render(
    <Group aria-label="Stack" orientation="vertical" className="gap-1">
      <button>Top</button>
    </Group>,
  );
  const group = screen.getByRole("group", { name: "Stack" });
  expect(group.dataset.orientation).toBe("vertical");
  expect(group.className.split(" ")).toContain("flex-col");
  expect(group.className.split(" ")).toContain("gap-1");
  expect(groupVariants()).not.toContain("flex-col");
});

test("the separator is vertical by default and can be horizontal", () => {
  const { container, rerender } = render(<GroupSeparator />);
  const separator = () => container.querySelector('[data-slot="separator"]');
  expect(separator().getAttribute("role")).toBe("separator");
  expect(separator().getAttribute("aria-orientation")).toBe("vertical");
  rerender(<GroupSeparator orientation="horizontal" />);
  expect(separator().getAttribute("aria-orientation")).toBe("horizontal");
});

test("group text can render as a label", () => {
  render(
    <GroupText render={<label htmlFor="url" />} className="px-2">
      https://
    </GroupText>,
  );
  const label = screen.getByText("https://");
  expect(label.tagName).toBe("LABEL");
  expect(label.getAttribute("for")).toBe("url");
  expect(label.className.split(" ")).toContain("px-2");
});

test("the ButtonGroup names render the same parts", () => {
  const { container } = render(
    <ButtonGroup aria-label="Pages">
      <button>Prev</button>
      <ButtonGroupSeparator />
      <ButtonGroupText>1 of 3</ButtonGroupText>
    </ButtonGroup>,
  );
  expect(screen.getByRole("group", { name: "Pages" }).dataset.slot).toBe(
    "group",
  );
  expect(container.querySelector('[data-slot="separator"]')).not.toBeNull();
  expect(screen.getByText("1 of 3").dataset.slot).toBe("group-text");
});
