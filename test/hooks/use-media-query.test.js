import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { useIsMobile, useMediaQuery } from "@/hooks/use-media-query";

let viewport;
beforeEach(() => {
  viewport = { width: window.innerWidth, height: window.innerHeight };
  window.happyDOM.setViewport({ width: 1024, height: 768 });
});
afterEach(() => window.happyDOM.setViewport(viewport));

const resize = (width) =>
  act(() => window.happyDOM.setViewport({ width, height: 768 }));
const matches = (query) =>
  renderHook(() => useMediaQuery(query)).result.current;

test("a breakpoint matches from its width up, and max- below it", () => {
  // The window is 1024 pixels wide.
  expect(matches("sm")).toBe(true);
  expect(matches("md")).toBe(true);
  expect(matches("lg")).toBe(true);
  expect(matches("xl")).toBe(false);
  expect(matches("max-lg")).toBe(false);
  expect(matches("max-xl")).toBe(true);
  expect(matches("md:max-xl")).toBe(true);
  expect(matches("md:max-lg")).toBe(false);
});

test("a query can be written as an object of widths and pointer", () => {
  expect(matches({ min: "md" })).toBe(true);
  expect(matches({ min: 1025 })).toBe(false);
  expect(matches({ max: 1025 })).toBe(true);
  expect(matches({ min: "sm", max: "xl" })).toBe(true);
  expect(matches({ pointer: "fine" })).toBe(true);
  expect(matches({ pointer: "coarse" })).toBe(false);
  expect(matches({})).toBe(true);
});

test("a CSS media query is used as it is", () => {
  expect(matches("(min-width: 1000px)")).toBe(true);
  expect(matches("(max-width: 1000px)")).toBe(false);
});

test("the answer follows the window as it is resized", async () => {
  const { result } = renderHook(() => useMediaQuery("max-md"));
  expect(result.current).toBe(false);
  await resize(500);
  expect(result.current).toBe(true);
  await resize(1024);
  expect(result.current).toBe(false);
});

test("a window narrower than 800 pixels is mobile", async () => {
  const { result } = renderHook(() => useIsMobile());
  expect(result.current).toBe(false);
  await resize(799);
  expect(result.current).toBe(true);
  await resize(800);
  expect(result.current).toBe(false);
});
