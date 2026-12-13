import { expect, test } from "bun:test";
import {
  getFolderItems,
  getItemThumbnail,
  getThumbnailKind,
  searchItems,
  sortItems,
  splitFileName,
  withFolderDetails,
} from "@/lib/item-utils";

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
  const thumbnails = getFolderItems(withFolderDetails(items)).map(
    getItemThumbnail,
  );
  expect(thumbnails).toEqual([
    "/item-thumbnails/folder.webp",
    "/item-thumbnails/empty_folder.webp",
  ]);
});

test("a folder holding only a subfolder is not empty", () => {
  const [outer] = withFolderDetails([
    folder("outer"),
    folder("inner", "outer"),
  ]);
  expect(getItemThumbnail(outer)).toBe("/item-thumbnails/folder.webp");
});

test("a file gets the icon for its extension, or the plain file icon", () => {
  const icon = (name) => getItemThumbnail({ name, itemType: "file" });
  expect(icon("report.pdf")).toBe("/item-thumbnails/pdf.webp");
  expect(icon("REPORT.PDF")).toBe("/item-thumbnails/pdf.webp");
  expect(icon("my.notes.v2.txt")).toBe("/item-thumbnails/text_file.webp");
  expect(icon("data.unknown")).toBe("/item-thumbnails/clean_file.webp");
  expect(icon("README")).toBe("/item-thumbnails/clean_file.webp");
  expect(getItemThumbnail(null)).toBe("/item-thumbnails/clean_file.webp");
  expect(icon("part.stl")).toBe("/item-thumbnails/3d_file.webp");
  expect(icon("disk.vhd")).toBe("/item-thumbnails/disk_image_file.webp");
});

test("items sort by the chosen order with folders first", () => {
  const file = (name, mimeType, size, messageId) => ({
    name,
    mimeType,
    size,
    messageId,
    itemType: "file",
  });
  const items = [
    file("photo10.png", "image/png", 5, 4),
    { ...folder("Work"), size: 0, messageId: 3 },
    file("photo2.png", "image/png", 5, 2),
    file("big.pdf", "application/pdf", 900, 1),
  ];
  const names = (order) => sortItems(items, order).map((item) => item.name);

  expect(names("name")).toEqual([
    "Work",
    "big.pdf",
    "photo2.png",
    "photo10.png",
  ]);
  expect(names("type")).toEqual([
    "Work",
    "big.pdf",
    "photo2.png",
    "photo10.png",
  ]);
  expect(names("size")).toEqual([
    "Work",
    "big.pdf",
    "photo2.png",
    "photo10.png",
  ]);
  expect(names("created")).toEqual([
    "Work",
    "photo10.png",
    "photo2.png",
    "big.pdf",
  ]);
  expect(items[0].name).toBe("photo10.png");
});

test("a file name is split into the part to edit and its extension", () => {
  expect(splitFileName("photo.PNG")).toEqual(["photo", ".PNG"]);
  expect(splitFileName("my.notes.v2.txt")).toEqual(["my.notes.v2", ".txt"]);
});

test("a name without an extension is left whole", () => {
  for (const name of ["README", ".env", "Invoice No. 5", "draft.", ""]) {
    expect(splitFileName(name)).toEqual([name, ""]);
  }
});

test("only files the window can draw get their own thumbnail", () => {
  const kind = (name, itemType = "file") =>
    getThumbnailKind({ name, itemType });
  expect(kind("Photo.JPG")).toBe("image");
  expect(kind("clip.mov")).toBe("video");
  expect(kind("report.pdf")).toBe("pdf");
  expect(kind("Inter.woff2")).toBe("font");
  for (const name of ["raw.cr2", "notes.txt", "README"]) {
    expect(kind(name)).toBeFalsy();
  }
  expect(kind("holiday.jpg", "folder")).toBeFalsy();
});

test("a search covers one folder with its subfolders, or the whole channel", () => {
  const file = (id, name, parentId) => ({
    id,
    name,
    parentId,
    itemType: "file",
  });
  const folder = (id, name, parentId) => ({
    id,
    name,
    parentId,
    itemType: "folder",
  });
  const items = [
    file("1", "Report.pdf", ""),
    folder("docs", "Documents", ""),
    file("2", "report 2025.pdf", "docs"),
    folder("old", "Old reports", "docs"),
    file("3", "REPORT 2020.pdf", "old"),
    file("4", "notes.txt", "old"),
    folder("pics", "Pictures", ""),
    file("5", "report cover.png", "pics"),
    // Its folder was deleted on another device.
    file("6", "lost report.pdf", "gone"),
  ];
  const found = (folderId, query) =>
    searchItems(items, folderId, query).map((item) => item.id);

  expect(found("docs", "report")).toEqual(["2", "old", "3"]);
  expect(found("old", " Report ")).toEqual(["3"]);
  expect(found("", "report")).toEqual(["1", "2", "old", "3", "5", "6"]);
  expect(found("pics", "notes")).toEqual([]);
});

test("a search ends when folders contain each other", () => {
  const items = [
    { id: "a", name: "a", parentId: "b", itemType: "folder" },
    { id: "b", name: "b", parentId: "a", itemType: "folder" },
  ];
  expect(searchItems(items, "other", "a")).toEqual([]);
});

test("a folder is as big as everything inside it at any depth", () => {
  const file = (id, size, parentId) => ({
    id,
    size,
    parentId,
    itemType: "file",
  });
  const items = withFolderDetails([
    file("top", 1, ""),
    folder("docs"),
    file("a", 10, "docs"),
    folder("old", "docs"),
    file("b", 200, "old"),
    file("c", 3000, "old"),
    folder("empty", "old"),
    // Its folder was deleted on another device.
    file("lost", 5, "gone"),
  ]);
  const size = (id) => items.find((item) => item.id === id).size;
  expect(size("docs")).toBe(3210);
  expect(size("old")).toBe(3200);
  expect(size("empty")).toBe(0);
  expect(size("b")).toBe(200);
});

test("folders that contain each other still get a size", () => {
  const items = withFolderDetails([
    folder("a", "b"),
    folder("b", "a"),
    { id: "f", size: 7, parentId: "a", itemType: "file" },
  ]);
  expect(items.map((item) => item.size)).toEqual([7, 7, 7]);
});
