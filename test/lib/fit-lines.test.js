import { expect, test } from "bun:test";
import { fitLines } from "@/lib/fit-lines";

// A line that holds 10 characters, each as wide as the next.
const fits = (text) => text.length <= 10;
const fit = (value) => fitLines(value, 2, fits);

test("a name that fits is left alone", () => {
  expect(fit("photo.png")).toBe("photo.png");
  expect(fit("0123456789")).toBe("0123456789");
});

test("a longer name uses two lines and keeps its end", () => {
  expect(fit("holiday photo.png")).toBe("holiday ph\noto.png");
  expect(fit("08-12-26 Time is precious 2025-34.mp4")).toBe(
    "08-12-26 T\nim…-34.mp4",
  );
});

test("no line is ever longer than allowed", () => {
  for (let length = 1; length < 60; length++) {
    const lines = fit("ab cd-ef.".repeat(7).slice(0, length)).split("\n");
    expect(lines.length).toBeLessThanOrEqual(2);
    expect(lines.every(fits)).toBe(true);
  }
});

test("spaces at a line break are dropped", () => {
  expect(fit("123456789 next.txt")).toBe("123456789\nnext.txt");
});

test("letters with marks and emoji are not split", () => {
  const letters = (text) => [...new Intl.Segmenter().segment(text)].length <= 4;
  expect(fitLines("किताबकिताब", 2, letters).split("\n")[0]).toBe("किताबकि");
  expect(fitLines("👩‍👩‍👧👍🏽👩‍👩‍👧👍🏽🎉", 2, letters)).toBe("👩‍👩‍👧👍🏽👩‍👩‍👧👍🏽\n🎉");
});

test("on one line a long name is shortened in the middle", () => {
  expect(fitLines("holiday photo.png", 1, fits)).toBe("ho…oto.png");
  expect(fitLines("photo.png", 1, fits)).toBe("photo.png");
});

test("more lines hold more of the name before it is shortened", () => {
  expect(fitLines("a long holiday photo.png", 3, fits)).toBe(
    "a long hol\niday photo\n.png",
  );
  expect(fitLines("0123456789".repeat(4), 3, fits).split("\n")).toEqual([
    "0123456789",
    "0123456789",
    "01…3456789",
  ]);
});

test("an empty name stays empty", () => {
  expect(fitLines("", 2, fits)).toBe("");
});
