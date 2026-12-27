import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { settle } from "../../helpers/react";

async function show(ui) {
  const { container, rerender } = render(ui);
  await settle();
  const parts = () => ({
    viewport: container.querySelector("[data-slot=scroll-area-viewport]"),
    content: container.querySelector("[data-slot=scroll-area-content]"),
  });
  return {
    parts,
    rerender: async (next) => {
      rerender(next);
      await settle();
    },
  };
}

test("wraps its children in a viewport and a content box", async () => {
  const { parts } = await show(
    <ScrollArea className="h-40">
      <p>Long list</p>
    </ScrollArea>,
  );
  const { viewport, content } = parts();
  expect(content.contains(screen.getByText("Long list"))).toBe(true);
  expect(viewport.contains(content)).toBe(true);
  expect(viewport.parentElement.classList.contains("h-40")).toBe(true);
});

test("content shrinks to the area unless told to keep its natural width", async () => {
  const { parts, rerender } = await show(<ScrollArea>x</ScrollArea>);
  expect(parseFloat(parts().content.style.minWidth)).toBe(0);
  await rerender(<ScrollArea clampContentMinWidth={false}>x</ScrollArea>);
  expect(parts().content.style.minWidth).toBe("fit-content");
});

test("options add their styles to the viewport and content", async () => {
  const { parts, rerender } = await show(<ScrollArea>x</ScrollArea>);
  const plain = parts();
  expect(plain.viewport.className).not.toContain("mask-t-from");
  expect(plain.viewport.className).not.toContain("overscroll-y-contain");
  expect(plain.content.classList.contains("size-full")).toBe(false);

  await rerender(
    <ScrollArea scrollFade overscrollContain scrollbarGutter fill>
      x
    </ScrollArea>,
  );
  const styled = parts();
  expect(styled.viewport.className).toContain("mask-t-from");
  expect(styled.viewport.className).toContain(
    "data-has-overflow-y:overscroll-y-contain",
  );
  expect(styled.viewport.className).toContain("data-has-overflow-y:pe-2.5");
  expect(styled.content.classList.contains("size-full")).toBe(true);
});
