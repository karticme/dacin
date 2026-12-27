import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { itemThumbnails } from "@/lib/item-thumbnails";

const icons = join(import.meta.dir, "../../public/item-thumbnails");
const entries = Object.entries(itemThumbnails);

test("every extension is written with its dot in lower case, so lookups find it", () => {
  for (const [extension] of entries) {
    expect(extension).toMatch(/^\.[a-z0-9]+$/);
  }
});

test("every icon named exists in the app", () => {
  const missing = entries
    .map(([, { thumbnail }]) => thumbnail)
    .filter((file) => !existsSync(join(icons, file)));
  expect(missing).toEqual([]);
});

test("a type is drawn as an image, video, PDF or font, or not at all", () => {
  for (const [, { generate }] of entries) {
    expect([false, "image", "video", "pdf", "font"]).toContain(generate);
  }
  const drawn = (extension) => itemThumbnails[extension].generate;
  expect(drawn(".png")).toBe("image");
  expect(drawn(".mp4")).toBe("video");
  expect(drawn(".pdf")).toBe("pdf");
  expect(drawn(".ttf")).toBe("font");
});
