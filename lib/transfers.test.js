import { expect, test } from "bun:test";
import { canHideTransfers } from "@/components/models/transfers-sheet";

const canHide = (...statuses) =>
  canHideTransfers(statuses.map((status) => ({ status })));

test("transfers can leave the sidebar once all of them ended", () => {
  expect(canHide("done", "cancelled")).toBe(true);
  expect(canHide("done", "running")).toBe(false);
  expect(canHide("queued")).toBe(false);
  expect(canHide()).toBe(false);
});

test("a failed transfer stays until it was seen", () => {
  expect(canHide("done", "failed")).toBe(false);
  expect(canHideTransfers([{ status: "failed", seen: true }])).toBe(true);
});
