import { expect, test } from "bun:test";
import { getItem, removeItem, setItem } from "@/lib/indexdb-utils";

test("a saved value can be read back", async () => {
  await setItem("app", "settings", { theme: "dark", sizes: [1, 2] });
  expect(await getItem("app", "settings")).toEqual({
    theme: "dark",
    sizes: [1, 2],
  });
});

test("saving again under a key replaces the value", async () => {
  await setItem("app", "count", 1);
  await setItem("app", "count", 2);
  expect(await getItem("app", "count")).toBe(2);
});

test("a key that was never saved, or was removed, reads as undefined", async () => {
  expect(await getItem("app", "missing")).toBeUndefined();
  await setItem("app", "token", "abc");
  await removeItem("app", "token");
  expect(await getItem("app", "token")).toBeUndefined();
});

test("each database keeps its own values", async () => {
  await setItem("first", "key", "one");
  await setItem("second", "key", "two");
  expect(await getItem("first", "key")).toBe("one");
  expect(await getItem("second", "key")).toBe("two");
});

test("a value that can't be stored is rejected", async () => {
  await expect(setItem("app", "callback", () => {})).rejects.toThrow();
  // The database still works afterwards.
  await setItem("app", "after", true);
  expect(await getItem("app", "after")).toBe(true);
});

test("a database made by an older version without the store still works", async () => {
  await new Promise((resolve, reject) => {
    const request = indexedDB.open("old", 1);
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
    request.onerror = () => reject(request.error);
  });
  await setItem("old", "key", "value");
  expect(await getItem("old", "key")).toBe("value");
});
