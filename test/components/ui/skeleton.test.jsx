import { expect, test } from "bun:test";
import { render } from "@testing-library/react";
import { Skeleton } from "@/components/ui/skeleton";

test("renders a placeholder block that takes classes and props", () => {
  const { container } = render(
    <Skeleton className="h-4 w-20" style={{ opacity: 0.5 }} title="loading" />,
  );
  const skeleton = container.querySelector("[data-slot=skeleton]");
  expect(skeleton.tagName).toBe("DIV");
  expect(skeleton.classList.contains("h-4")).toBe(true);
  expect(skeleton.classList.contains("w-20")).toBe(true);
  expect(skeleton.style.opacity).toBe("0.5");
  expect(skeleton.title).toBe("loading");
});
