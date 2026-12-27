import { expect, test } from "bun:test";
import { cn } from "@/lib/utils";

test("class names are joined, falsy ones dropped and later Tailwind classes win", () => {
  expect(cn("p-2", false && "hidden", null, "text-sm", "p-4")).toBe(
    "text-sm p-4",
  );
  expect(cn("rounded", { "font-bold": true, italic: false })).toBe(
    "rounded font-bold",
  );
  expect(cn("block", { hidden: true })).toBe("hidden");
});
