import { expect, test } from "bun:test";
import { getFolderItems, getItemThumbnail } from "./item-utils";

const folder = (id, parentId = "") => ({
  id,
  parentId,
  name: id,
  itemType: "folder",
});

test("a folder with nothing inside gets the empty folder thumbnail", () => {
  const items = [
    folder("full"),
    folder("empty"),
    { id: "photo", parentId: "full", name: "photo", itemType: "file" },
  ];
  const thumbnails = getFolderItems(items).map(getItemThumbnail);
  expect(thumbnails).toEqual([
    "/item-thumbnails/folder.webp",
    "/item-thumbnails/empty_folder.webp",
  ]);
});

test("a folder holding only a subfolder is not empty, even while searching", () => {
  const items = [folder("outer"), folder("inner", "outer")];
  const [outer] = getFolderItems(items, "", "outer");
  expect(getItemThumbnail(outer)).toBe("/item-thumbnails/folder.webp");
});
