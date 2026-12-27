import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { act, render, screen } from "@testing-library/react";
import { mockConvertFileSrc } from "@tauri-apps/api/mocks";
import ItemThumbnail from "@/components/view/item-thumbnail";
import { fakeRust } from "../../helpers/tauri";
import { settle } from "../../helpers/react";

const photo = {
  id: "1",
  name: "beach.png",
  channelId: 7,
  messageId: 11,
  documentMessageId: 12,
  size: 2048,
};

// happy-dom never reports an element on screen, so the test does.
const observers = [];
const RealIntersectionObserver = globalThis.IntersectionObserver;

beforeEach(() => {
  mockConvertFileSrc("linux");
  globalThis.IntersectionObserver = class {
    constructor(callback) {
      this.callback = callback;
      this.disconnected = false;
      observers.push(this);
    }
    observe() {}
    disconnect() {
      this.disconnected = true;
    }
  };
});

afterEach(() => {
  globalThis.IntersectionObserver = RealIntersectionObserver;
  observers.length = 0;
});

async function scrollIntoView(isIntersecting = true) {
  await act(async () => observers.at(-1).callback([{ isIntersecting }]));
  await settle();
}

test("an item shows the icon of its type until it is on screen", () => {
  const calls = fakeRust();
  render(
    <>
      <ItemThumbnail item={{ id: "1", name: "notes.txt" }} />
      <ItemThumbnail item={{ id: "2", name: "Trips", type: "folder" }} />
    </>,
  );
  expect(screen.getByAltText("notes.txt").getAttribute("src")).toBe(
    "/item-thumbnails/text_file.webp",
  );
  expect(screen.getByAltText("Trips").getAttribute("src")).toBe(
    "/item-thumbnails/folder.webp",
  );
  expect(calls).toEqual([]);
});

test("an item on screen shows its own thumbnail once there is one", async () => {
  const calls = fakeRust({ get_thumbnail: "/cache/12.png" });
  render(<ItemThumbnail item={photo} accessHash={99} />);
  await scrollIntoView();
  expect(calls).toEqual([
    { cmd: "get_thumbnail", args: { channelId: 7, documentId: 12 } },
  ]);
  expect(screen.getByAltText("beach.png").getAttribute("src")).toBe(
    "asset://localhost/%2Fcache%2F12.png",
  );
  // Once it has one, it stops watching the item.
  expect(observers.at(-1).disconnected).toBe(true);
});

test("an item that only passed by the screen doesn't load anything", async () => {
  const calls = fakeRust({ get_thumbnail: "/cache/12.png" });
  render(<ItemThumbnail item={photo} accessHash={99} />);
  await scrollIntoView(false);
  expect(calls).toEqual([]);
  expect(screen.getByAltText("beach.png").getAttribute("src")).toBe(
    "/item-thumbnails/image.webp",
  );
});

test("a file that can't have a thumbnail keeps its icon", async () => {
  const calls = fakeRust({ get_thumbnail: "" });
  render(<ItemThumbnail item={photo} accessHash={99} />);
  await scrollIntoView();
  expect(calls).toHaveLength(1);
  expect(screen.getByAltText("beach.png").getAttribute("src")).toBe(
    "/item-thumbnails/image.webp",
  );
});

test("a thumbnail that fails to load leaves the icon and a warning", async () => {
  fakeRust({ get_thumbnail: () => Promise.reject("disk full") });
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(<ItemThumbnail item={photo} accessHash={99} />);
    await scrollIntoView();
    expect(screen.getByAltText("beach.png").getAttribute("src")).toBe(
      "/item-thumbnails/image.webp",
    );
    expect(warn).toHaveBeenCalledWith(
      '[thumbnail] "beach.png" keeps its icon:',
      "disk full",
    );
  } finally {
    warn.mockRestore();
  }
});

test("a type without thumbnails never asks Rust", async () => {
  const calls = fakeRust();
  render(<ItemThumbnail item={{ ...photo, name: "song.flac" }} />);
  await scrollIntoView();
  expect(calls).toEqual([]);
});
