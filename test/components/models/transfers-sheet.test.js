import { expect, test } from "bun:test";
import {
  canHideTransfers,
  isTransferActive,
  nextOpening,
  transfersLabel,
} from "@/components/models/transfers-sheet";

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

test("a file being opened is tracked until its download ends", () => {
  const none = new Map();
  const queued = nextOpening(none, "a", { id: "t1", status: "queued" });
  expect([...queued]).toEqual([["a", "t1"]]);
  expect(none.size).toBe(0);
  // Progress changes nothing, so the items aren't drawn again.
  expect(
    nextOpening(queued, "a", { id: "t1", status: "running", percent: 40 }),
  ).toBe(queued);
  for (const status of ["done", "failed", "cancelled"])
    expect(nextOpening(queued, "a", { id: "t1", status }).size).toBe(0);
  expect(nextOpening(none, "a", { id: "t1", status: "done" })).toBe(none);
});

const label = (...transfers) =>
  transfersLabel(transfers.map(([kind, status]) => ({ kind, status })));

test("the transfers are named after what is still going on", () => {
  expect(label(["upload", "running"], ["upload", "queued"])).toBe("Uploading");
  expect(label(["download", "running"], ["upload", "done"])).toBe(
    "Downloading",
  );
  expect(label(["upload", "running"], ["download", "queued"])).toBe(
    "Transferring",
  );
  expect(label(["upload", "done"], ["download", "failed"])).toBe("Transfers");
  expect(label()).toBe("Transfers");
});

test("only a queued or running transfer is still going on", () => {
  for (const status of ["queued", "running"])
    expect(isTransferActive({ status })).toBe(true);
  for (const status of ["done", "failed", "cancelled"])
    expect(isTransferActive({ status })).toBe(false);
});
