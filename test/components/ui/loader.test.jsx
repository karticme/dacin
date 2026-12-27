import { describe, expect, test } from "bun:test";
import { render } from "@testing-library/react";
import { Loader } from "@/components/ui/loader";

// The 3x3 grid, top row first: the square whose animation begins at 0ms lights up first.
const firstLit = (container) => {
  const begins = [...container.querySelectorAll("animate")].map((a) =>
    a.getAttribute("begin"),
  );
  return begins.indexOf("0ms");
};

test("draws nine animated squares, hidden from screen readers", () => {
  const { container } = render(<Loader />);
  const svg = container.querySelector("svg");
  expect(svg.getAttribute("aria-hidden")).toBe("true");
  expect(svg.querySelectorAll("rect")).toHaveLength(9);
  expect(svg.querySelectorAll("animate")).toHaveLength(9);
});

test("a size in className replaces the default size", () => {
  const { container } = render(<Loader className="size-8" />);
  const classes = container.querySelector("svg").classList;
  expect(classes.contains("size-8")).toBe(true);
  expect(classes.contains("size-4")).toBe(false);
  expect(classes.contains("text-primary")).toBe(true);
});

describe("the wave starts at the edge facing its direction", () => {
  test.each([
    ["down", 1], // top middle
    ["up", 7], // bottom middle
    ["left", 5], // middle right
    ["right", 3], // middle left
  ])("%s", (direction, index) => {
    const { container } = render(<Loader direction={direction} />);
    expect(firstLit(container)).toBe(index);
  });

  test("down is the default", () => {
    const { container } = render(<Loader />);
    expect(firstLit(container)).toBe(1);
  });
});
