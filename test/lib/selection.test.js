import { expect, test } from "bun:test";
import {
  autoScrollStep,
  flightTransform,
  nextSelection,
  rectSelection,
} from "@/lib/selection";

const order = ["a", "b", "c", "d", "e"];
const none = { ids: [], anchor: null };
const click = (selection, id, keys = {}) =>
  nextSelection(selection, id, keys, order);

test("a plain click selects only that item", () => {
  expect(click(none, "b")).toEqual({ ids: ["b"], anchor: "b" });
  expect(click({ ids: ["a", "c"], anchor: "c" }, "d")).toEqual({
    ids: ["d"],
    anchor: "d",
  });
});

test("Command adds an item, or takes a selected one away", () => {
  const two = click(click(none, "a"), "c", { toggle: true });
  expect(two).toEqual({ ids: ["a", "c"], anchor: "c" });
  expect(click(two, "a", { toggle: true })).toEqual({
    ids: ["c"],
    anchor: "a",
  });
});

test("Shift selects everything from the last clicked item, both ways", () => {
  expect(click(click(none, "b"), "d", { range: true })).toEqual({
    ids: ["b", "c", "d"],
    anchor: "b",
  });
  expect(click({ ids: ["d"], anchor: "d" }, "a", { range: true })).toEqual({
    ids: ["a", "b", "c", "d"],
    anchor: "d",
  });
});

test("Shift without a shown starting point selects only that item", () => {
  expect(click(none, "c", { range: true })).toEqual({
    ids: ["c"],
    anchor: "c",
  });
  expect(click({ ids: ["x"], anchor: "x" }, "c", { range: true })).toEqual({
    ids: ["c"],
    anchor: "c",
  });
});

// Four items in a 2 × 2 grid, 20 apart.
const boxes = [
  { id: "a", left: 0, top: 0, right: 100, bottom: 100 },
  { id: "b", left: 120, top: 0, right: 220, bottom: 100 },
  { id: "c", left: 0, top: 120, right: 100, bottom: 220 },
  { id: "d", left: 120, top: 120, right: 220, bottom: 220 },
];
const point = (x, y) => ({ x, y });

test("a rectangle selects the items it overlaps, dragged either way", () => {
  const ab = { ids: ["a", "b"], anchor: "a" };
  expect(rectSelection(boxes, point(50, 50), point(130, 60))).toEqual(ab);
  expect(rectSelection(boxes, point(130, 60), point(50, 50))).toEqual(ab);
  expect(rectSelection(boxes, point(210, 210), point(90, 90)).ids).toEqual([
    "a",
    "b",
    "c",
    "d",
  ]);
});

test("a rectangle that only touches an item, or only a gap, selects nothing", () => {
  expect(rectSelection(boxes, point(100, 0), point(120, 220))).toEqual(none);
  expect(rectSelection(boxes, point(105, 105), point(105, 105))).toEqual(none);
});

test("with Command or Shift the rectangle adds to the selection", () => {
  const d = { ids: ["d"], anchor: "d" };
  expect(rectSelection(boxes, point(50, 50), point(130, 60), d)).toEqual({
    ids: ["d", "a", "b"],
    anchor: "d",
  });
  // Items already selected are not listed twice, and an empty rectangle keeps the selection.
  const a = { ids: ["a"], anchor: "a" };
  expect(rectSelection(boxes, point(50, 50), point(130, 60), a).ids).toEqual([
    "a",
    "b",
  ]);
  expect(rectSelection(boxes, point(105, 105), point(110, 110), d)).toEqual(d);
  expect(rectSelection(boxes, point(50, 50), point(60, 60), none)).toEqual({
    ids: ["a"],
    anchor: "a",
  });
});

test("the items area scrolls only near its top or bottom edge, faster further in", () => {
  expect(autoScrollStep(300, 100, 500)).toBe(0);
  expect(autoScrollStep(140, 100, 500)).toBe(0);
  expect(autoScrollStep(130, 100, 500)).toBe(-5);
  expect(autoScrollStep(470, 100, 500)).toBe(5);
  expect(autoScrollStep(105, 100, 500)).toBeLessThan(-5);
  // Past the edge it doesn't keep speeding up.
  expect(autoScrollStep(-900, 100, 500)).toBe(autoScrollStep(60, 100, 500));
  expect(autoScrollStep(9000, 100, 500)).toBe(autoScrollStep(540, 100, 500));
});

// A drag preview card is 70 px square at the preview's top-left (`at`); a flight starts with it laid
// over a thumbnail elsewhere on screen.
const card = { width: 70, height: 70 };

test("a card flies from a thumbnail of the same size where it is", () => {
  const thumbnail = { left: 300, top: 200, width: 70, height: 70 };
  expect(flightTransform(thumbnail, card, { left: 100, top: 50 })).toBe(
    "translate(200px, 150px) scale(1)",
  );
});

test("a card flies from a small list icon shrunk onto it, centre on centre", () => {
  // A 20 px icon centred at (110, 60), with the preview at the origin.
  const icon = { left: 100, top: 50, width: 20, height: 20 };
  const transform = flightTransform(icon, card, { left: 0, top: 0 });
  const [x, y, scale] = transform.match(/-?[\d.]+/g).map(Number);
  expect(scale).toBeCloseTo(20 / 70);
  expect(x + (70 * scale) / 2).toBeCloseTo(110);
  expect(y + (70 * scale) / 2).toBeCloseTo(60);
});

test("a wide thumbnail keeps its width, so the card isn't stretched", () => {
  const photo = { left: 0, top: 0, width: 140, height: 70 };
  const transform = flightTransform(photo, card, { left: 0, top: 0 });
  expect(transform).toBe("translate(0px, -35px) scale(2)");
});
