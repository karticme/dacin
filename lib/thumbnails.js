import { convertFileSrc } from "@tauri-apps/api/core";
import { getThumbnailKind } from "@/lib/item-utils";
import {
  getThumbnail,
  getThumbnailSource,
  getUploadSource,
  saveThumbnail,
} from "@/lib/telegram";

const SIZE = 256;
const TIMEOUT_MS = 20_000;
// Videos are read in pieces, everything else whole into memory.
const MAX_IN_MEMORY = 200 * 1024 * 1024;

function createCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function drawScaled(source, width, height) {
  const scale = SIZE / Math.max(width, height);
  const canvas = createCanvas(width * scale, height * scale);
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function nextEvent(element, name) {
  return new Promise((resolve, reject) => {
    element.addEventListener(name, resolve, { once: true });
    element.addEventListener("error", () => reject(element.error), {
      once: true,
    });
  });
}

async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Reading the file: ${response.status}`);
  return response.arrayBuffer();
}

// Each returns a canvas of at most SIZE x SIZE. `crossOrigin` lets the canvas be read back.
const draw = {
  async image(url) {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = url;
    await image.decode();
    // An SVG may have no size of its own.
    return drawScaled(
      image,
      image.naturalWidth || SIZE,
      image.naturalHeight || SIZE,
    );
  },

  async video(url) {
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;
    try {
      await nextEvent(video, "loadeddata");
      // The very first frame is often black.
      video.currentTime = Math.min(1, video.duration / 10);
      await nextEvent(video, "seeked");
      return drawScaled(video, video.videoWidth, video.videoHeight);
    } finally {
      video.removeAttribute("src");
      video.load();
    }
  },

  async pdf(url) {
    // The legacy build also runs on the older WebKit of older macOS versions.
    const { getDocument, GlobalWorkerOptions } =
      await import("pdfjs-dist/legacy/build/pdf.min.mjs");
    GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
      import.meta.url,
    ).href;
    const task = getDocument({ data: await fetchBytes(url) });
    try {
      const page = await (await task.promise).getPage(1);
      const { width, height } = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: SIZE / Math.max(width, height),
      });
      const canvas = createCanvas(viewport.width, viewport.height);
      await page.render({ canvas, viewport }).promise;
      return canvas;
    } finally {
      task.destroy();
    }
  },

  // "Aa" on a white card, with lines at the baseline and the height of small letters.
  async font(url) {
    const font = new FontFace("dacin-thumbnail", await fetchBytes(url));
    await font.load();
    document.fonts.add(font);
    try {
      const measure = createCanvas(1, 1).getContext("2d");
      measure.font = `${SIZE / 2}px dacin-thumbnail`;
      const text = measure.measureText("Aa");
      const xHeight = measure.measureText("x").actualBoundingBoxAscent;
      const left = 16 + text.actualBoundingBoxLeft;
      const baseline = 12 + text.actualBoundingBoxAscent;
      const width = left + text.actualBoundingBoxRight + 16;
      const height = baseline + text.actualBoundingBoxDescent + 12;

      const scale = SIZE / Math.max(width, height);
      const canvas = createCanvas(width * scale, height * scale);
      const context = canvas.getContext("2d");
      context.scale(scale, scale);
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      context.fillStyle = "#aaa";
      context.fillRect(0, baseline, width, 1 / scale);
      context.fillRect(0, baseline - xHeight, width, 1 / scale);
      context.fillStyle = "#000";
      context.font = measure.font;
      context.fillText("Aa", left, baseline);
      return canvas;
    } finally {
      document.fonts.delete(font);
    }
  },
};

// Draws the file at `url` and returns the picture as base64.
export async function drawThumbnail(kind, url) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("Drawing the thumbnail took too long")),
      TIMEOUT_MS,
    );
  });
  try {
    const canvas = await Promise.race([draw[kind](url), timeout]);
    // JPEG is about ten times smaller, but only PNG keeps see-through parts.
    const seeThrough = kind === "image" && !/\.(jpe?g|hei[cf])$/i.test(url);
    const type = seeThrough ? "image/png" : "image/jpeg";
    return canvas.toDataURL(type, 0.8).split(",")[1];
  } finally {
    clearTimeout(timer);
  }
}

function isTooLarge(kind, size) {
  return kind !== "video" && size > MAX_IN_MEMORY;
}

async function makeThumbnail(item, kind, accessHash) {
  if (isTooLarge(kind, item.size)) return;
  const source = await getThumbnailSource(
    item.channelId,
    accessHash,
    item.messageId,
  );
  if (!source) return;
  const image = await drawThumbnail(kind, convertFileSrc(source)).catch(
    (error) => {
      console.warn(`[thumbnail] could not draw "${item.name}":`, error);
      return "";
    },
  );
  await saveThumbnail(item.channelId, item.documentMessageId, image);
}

// One at a time: each may download a file or hold a large image in memory.
let queue = Promise.resolve();

/**
 * The URL of a file's own thumbnail, drawn first if there is none yet.
 * @param {Object} item
 * @param {number} accessHash - Access hash of the item's channel
 * @param {() => boolean} [isWanted] - Asked when the item's turn to be drawn comes
 * @returns {Promise<string|null>} null when the item keeps its icon
 */
export async function loadThumbnail(item, accessHash, isWanted = () => true) {
  const kind = getThumbnailKind(item);
  if (!kind) return null;

  const saved = () => getThumbnail(item.channelId, item.documentMessageId);
  let path = await saved();
  if (path === null) {
    const turn = queue.then(async () => {
      if (!isWanted()) return;
      // It may have been drawn while this one waited.
      if ((await saved()) === null) await makeThumbnail(item, kind, accessHash);
    });
    queue = turn.catch(() => {});
    await turn;
    path = await saved();
  }
  return path ? convertFileSrc(path) : null;
}

/**
 * A thumbnail of a file that is still being uploaded, as a data URL.
 * @param {{id: string, name: string, size: number}} transfer
 * @returns {Promise<string|null>} null when the file keeps its icon
 */
export async function drawUpload({ id, name, size }) {
  const kind = getThumbnailKind({ name });
  if (!kind || isTooLarge(kind, size)) return null;

  const turn = queue.then(async () => {
    const source = await getUploadSource(id);
    if (!source) return null;
    const image = await drawThumbnail(kind, convertFileSrc(source));
    return `data:image/png;base64,${image}`;
  });
  queue = turn.catch(() => {});
  return turn;
}
