import { expect, test } from "bun:test";
import {
  buildFolderBreadcrumbs,
  canMoveInto,
  fileDragPoint,
  fileDropFolder,
  getFolderItems,
  getItemSizeDisplay,
  getItemThumbnail,
  getItemTypeDisplay,
  getThumbnailKind,
  isFolderItem,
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

test("items can be dropped on a folder outside themselves where they aren't yet", () => {
  const items = [
    folder("trip"),
    folder("inner", "trip"),
    folder("deep", "inner"),
    { id: "photo", parentId: "trip", itemType: "file" },
    folder("other"),
  ];
  const [trip, inner, deep, photo, other] = items;
  const canMove = (moved, target) => canMoveInto(items, moved, target);

  expect(canMove([photo], "other")).toBe(true);
  expect(canMove([photo, inner], "")).toBe(true);
  expect(canMove([trip], "other")).toBe(true);
  expect(canMove([photo], "deep")).toBe(true);
  // Into itself or below itself.
  expect(canMove([trip], "trip")).toBe(false);
  expect(canMove([trip, photo], "deep")).toBe(false);
  // Where everything already is.
  expect(canMove([photo, inner], "trip")).toBe(false);
  expect(canMove([other, trip], "")).toBe(false);
  expect(canMove([deep], "inner")).toBe(false);
});

test("a file's type is its extension in capitals, or File without one", () => {
  const type = (name) =>
    getItemTypeDisplay({ name, itemType: "file", mimeType: "image/png" });
  expect(type("photo.png")).toBe("PNG");
  expect(type("report.Pdf")).toBe("PDF");
  expect(type("backup.tar.gz")).toBe("GZ");
  for (const name of ["README", ".env", "Invoice No. 5", "draft."]) {
    expect(type(name)).toBe("File");
  }
  expect(getItemTypeDisplay(folder("Work"))).toBe("Folder");
});

test("an empty folder's size is 0 KB, and an empty file shows none", () => {
  expect(getItemSizeDisplay({ ...folder("Work"), size: 0 })).toBe("0 KB");
  expect(getItemSizeDisplay({ ...folder("Work"), size: 2048 })).toBe("2 KB");
  const file = (size) => ({ name: "a.txt", itemType: "file", size });
  expect(getItemSizeDisplay(file(2999))).toBe("2.9 KB");
  expect(getItemSizeDisplay(file(0))).toBe("");
});

test("a file drag's position is in CSS pixels, except on Windows", () => {
  // macOS reports points and Linux widget pixels, though Tauri calls them physical.
  expect(fileDragPoint({ x: 600, y: 300 }, false, 2)).toEqual([600, 300]);
  expect(fileDragPoint({ x: 1200, y: 600 }, true, 2)).toEqual([600, 300]);
  expect(fileDragPoint({ x: 150, y: 90 }, true, 1.5)).toEqual([100, 60]);
});

test("dropped files go into the folder under the pointer, or the open one", () => {
  const area = { contains: (element) => element.inArea };
  const at = (folder, inArea = true) => ({
    inArea,
    closest: (selector) =>
      selector === "[data-drop-folder]" && folder !== undefined
        ? { dataset: { dropFolder: folder } }
        : null,
  });
  expect(fileDropFolder(at("f1"), area, "open")).toBe("f1");
  expect(fileDropFolder(at(), area, "open")).toBe("open");
  expect(fileDropFolder(at(), area, "")).toBe("");
  // Outside the items area, over nothing, or with no folder open: no drop.
  expect(fileDropFolder(at("f1", false), area, "open")).toBe(null);
  expect(fileDropFolder(null, area, "open")).toBe(null);
  expect(fileDropFolder(at("f1"), area, null)).toBe(null);
});

test("an item is a folder whichever way Rust names its type", () => {
  expect(isFolderItem({ itemType: "folder" })).toBe(true);
  expect(isFolderItem({ type: "folder" })).toBe(true);
  expect(isFolderItem({ item_type: "folder" })).toBe(true);
  expect(isFolderItem({ itemType: "file" })).toBe(false);
  expect(isFolderItem(null)).toBe(false);
  expect(isFolderItem(undefined)).toBe(false);
});

test("the path bar shows the channel, then every folder down to the open one", () => {
  const items = [
    folder("docs"),
    { ...folder("old"), parentId: undefined, parent_id: "docs" },
    folder("2020", "old"),
    { id: "f", name: "notes.txt", parentId: "2020", itemType: "file" },
  ];
  const path = (id, rootName) =>
    buildFolderBreadcrumbs(items, id, rootName).map(({ id, name }) => [
      id,
      name,
    ]);

  expect(path("2020", "Photos")).toEqual([
    ["", "Photos"],
    ["docs", "docs"],
    ["old", "old"],
    ["2020", "2020"],
  ]);
  expect(path("", "Photos")).toEqual([["", "Photos"]]);
});

test("the channel is called Channel when it has no name", () => {
  expect(buildFolderBreadcrumbs()).toEqual([{ id: "", name: "Channel" }]);
  expect(buildFolderBreadcrumbs([], "", "")).toEqual([
    { id: "", name: "Channel" },
  ]);
});

test("the path stops at a folder that is gone or isn't a folder", () => {
  const items = [
    folder("inner", "deleted"),
    { id: "file", name: "file", parentId: "", itemType: "file" },
  ];
  expect(buildFolderBreadcrumbs(items, "inner", "C")).toEqual([
    { id: "", name: "C" },
    { id: "inner", name: "inner" },
  ]);
  expect(buildFolderBreadcrumbs(items, "file", "C")).toEqual([
    { id: "", name: "C" },
  ]);
});

test("the path ends when folders contain each other", () => {
  const items = [folder("a", "b"), folder("b", "a")];
  const path = buildFolderBreadcrumbs(items, "a", "C");
  expect(path[0]).toEqual({ id: "", name: "C" });
  expect(path.length).toBeLessThanOrEqual(51);
});
