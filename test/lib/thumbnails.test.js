import {
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  spyOn,
  test,
} from "bun:test";
import { mockConvertFileSrc } from "@tauri-apps/api/mocks";
import { drawThumbnail, drawUpload, loadThumbnail } from "@/lib/thumbnails";
import { fakeRust } from "../helpers/tauri";

const MB = 1024 * 1024;
const url = (path) => `asset://localhost/${encodeURIComponent(path)}`;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// happy-dom draws nothing: a fake 2D context records what is drawn, and each picture made is
// recorded with its size, type and quality.
let drawn;
let pictures;
let natural;
const restores = [];

function stub(object, key, descriptor) {
  const own = Object.getOwnPropertyDescriptor(object, key);
  Object.defineProperty(object, key, { configurable: true, ...descriptor });
  restores.push(() =>
    own ? Object.defineProperty(object, key, own) : delete object[key],
  );
}

beforeEach(() => {
  mockConvertFileSrc("linux");
  drawn = [];
  pictures = [];
  natural = { width: 1024, height: 512 };
  const getContext = spyOn(HTMLCanvasElement.prototype, "getContext");
  getContext.mockImplementation(function () {
    const canvas = this;
    return {
      drawImage: (source, x, y, width, height) =>
        drawn.push({ source, x, y, width, height, canvas }),
    };
  });
  const toDataURL = spyOn(HTMLCanvasElement.prototype, "toDataURL");
  toDataURL.mockImplementation(function (type, quality) {
    pictures.push({ type, quality, width: this.width, height: this.height });
    return `data:${type};base64,UElDVFVSRQ==`;
  });
  const decode = spyOn(HTMLImageElement.prototype, "decode");
  decode.mockResolvedValue();
  restores.push(() => getContext.mockRestore());
  restores.push(() => toDataURL.mockRestore());
  restores.push(() => decode.mockRestore());
  stub(HTMLImageElement.prototype, "naturalWidth", {
    get: () => natural.width,
  });
  stub(HTMLImageElement.prototype, "naturalHeight", {
    get: () => natural.height,
  });
});

afterEach(() => {
  for (const restore of restores.splice(0).reverse()) restore();
  jest.useRealTimers();
});

describe("drawing a thumbnail", () => {
  test("an image is scaled to 256 pixels on its longer side and returned as base64", async () => {
    const image = await drawThumbnail("image", url("/files/wide.png"));
    expect(image).toBe("UElDVFVSRQ==");
    expect(drawn).toHaveLength(1);
    expect(drawn[0].source.src).toBe(url("/files/wide.png"));
    expect(drawn[0]).toMatchObject({ x: 0, y: 0, width: 256, height: 128 });
    expect(pictures).toEqual([
      { type: "image/png", quality: 0.8, width: 256, height: 128 },
    ]);
  });

  test("a tall image keeps its shape", async () => {
    natural = { width: 300, height: 1200 };
    await drawThumbnail("image", url("/files/tall.png"));
    expect(pictures[0]).toMatchObject({ width: 64, height: 256 });
  });

  test("an image without a size of its own, like some SVGs, is drawn square", async () => {
    natural = { width: 0, height: 0 };
    await drawThumbnail("image", url("/files/logo.svg"));
    expect(pictures[0]).toMatchObject({ width: 256, height: 256 });
  });

  test("photos are saved as JPEG, images that can be see-through as PNG", async () => {
    const typeOf = async (name) => {
      pictures = [];
      await drawThumbnail("image", url(`/files/${name}`));
      return pictures[0].type;
    };
    for (const name of ["a.jpg", "a.JPEG", "a.heic", "a.HEIF"]) {
      expect(await typeOf(name)).toBe("image/jpeg");
    }
    for (const name of ["a.png", "a.webp", "a.gif", "a.svg"]) {
      expect(await typeOf(name)).toBe("image/png");
    }
  });

  test("an image that can't be decoded fails", async () => {
    HTMLImageElement.prototype.decode.mockRejectedValue(new Error("bad image"));
    await expect(
      drawThumbnail("image", url("/files/broken.png")),
    ).rejects.toThrow("bad image");
  });

  test("drawing gives up after 20 seconds", async () => {
    jest.useFakeTimers();
    HTMLImageElement.prototype.decode.mockReturnValue(new Promise(() => {}));
    let failed = null;
    const drawing = drawThumbnail("image", url("/files/slow.png")).catch(
      (error) => (failed = error),
    );
    jest.advanceTimersByTime(19_999);
    await Promise.resolve();
    expect(failed).toBeNull();
    jest.advanceTimersByTime(1);
    await drawing;
    expect(failed.message).toBe("Drawing the thumbnail took too long");
  });

  describe("a video", () => {
    let videos;
    beforeEach(() => {
      videos = [];
      const create = document.createElement.bind(document);
      const spy = spyOn(document, "createElement").mockImplementation(
        (tag, options) => {
          const element = create(tag, options);
          if (tag === "video") videos.push(element);
          return element;
        },
      );
      restores.push(() => spy.mockRestore());
    });

    // Gives the video its length and size, as a browser does once it has loaded.
    const load = (video, duration, width, height) => {
      for (const [key, value] of Object.entries({
        duration,
        videoWidth: width,
        videoHeight: height,
      }))
        Object.defineProperty(video, key, { value, configurable: true });
      video.dispatchEvent(new Event("loadeddata"));
    };

    test("is drawn from a frame a tenth of the way in, at most a second in, as JPEG", async () => {
      for (const [duration, frameAt] of [
        [5, 0.5],
        [60, 1],
      ]) {
        pictures = [];
        const drawing = drawThumbnail("video", url("/files/clip.mp4"));
        await tick();
        const video = videos.at(-1);
        expect(video.src).toBe(url("/files/clip.mp4"));
        expect(video.muted).toBe(true);
        load(video, duration, 1920, 1080);
        await tick();
        expect(video.currentTime).toBe(frameAt);
        video.dispatchEvent(new Event("seeked"));
        expect(await drawing).toBe("UElDVFVSRQ==");
        expect(drawn.at(-1).source).toBe(video);
        expect(pictures).toEqual([
          { type: "image/jpeg", quality: 0.8, width: 256, height: 144 },
        ]);
        // It stops loading the file.
        expect(video.hasAttribute("src")).toBe(false);
      }
    });

    test("that can't be read fails and stops loading", async () => {
      const drawing = drawThumbnail("video", url("/files/broken.mp4"));
      await tick();
      const video = videos.at(-1);
      const error = { code: 4, message: "unsupported" };
      Object.defineProperty(video, "error", {
        value: error,
        configurable: true,
      });
      video.dispatchEvent(new Event("error"));
      await expect(drawing).rejects.toBe(error);
      expect(video.hasAttribute("src")).toBe(false);
    });
  });

  test("a PDF whose file can't be read fails", async () => {
    const fetched = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("", { status: 404 }),
    );
    restores.push(() => fetched.mockRestore());
    await expect(drawThumbnail("pdf", url("/files/gone.pdf"))).rejects.toThrow(
      "Reading the file: 404",
    );
    expect(fetched).toHaveBeenCalledWith(url("/files/gone.pdf"));
  });
});

const photo = {
  id: "p",
  name: "photo.png",
  itemType: "file",
  channelId: 11,
  messageId: 5,
  documentMessageId: 9,
  size: 1000,
};
const cmds = (calls) => calls.map(({ cmd }) => cmd);

// Rust with saved thumbnails: `saved` maps a document id to its path, or to "" for none.
function rustWithThumbnails(saved = {}, answers = {}) {
  return fakeRust({
    get_thumbnail: ({ documentId }) => saved[documentId] ?? null,
    get_thumbnail_source: ({ messageId }) => `/files/${messageId}.png`,
    save_thumbnail: ({ documentId, image }) => {
      saved[documentId] = image && `/thumbnails/${documentId}.png`;
      return null;
    },
    ...answers,
  });
}

describe("loading a thumbnail", () => {
  test("a file the window can't draw, or a folder, keeps its icon without asking Rust", async () => {
    const calls = rustWithThumbnails();
    expect(await loadThumbnail({ ...photo, name: "notes.txt" }, 22)).toBeNull();
    expect(
      await loadThumbnail({ ...photo, itemType: "folder" }, 22),
    ).toBeNull();
    expect(calls).toEqual([]);
  });

  test("a saved thumbnail is shown from its file", async () => {
    const calls = rustWithThumbnails({ 9: "/thumbnails/9.png" });
    expect(await loadThumbnail(photo, 22)).toBe(url("/thumbnails/9.png"));
    expect(calls).toEqual([
      { cmd: "get_thumbnail", args: { channelId: 11, documentId: 9 } },
    ]);
  });

  test("a file marked as having no thumbnail keeps its icon", async () => {
    const calls = rustWithThumbnails({ 9: "" });
    expect(await loadThumbnail(photo, 22)).toBeNull();
    expect(cmds(calls)).toEqual(["get_thumbnail"]);
  });

  test("a missing thumbnail is drawn from the file, saved, and shown", async () => {
    const calls = rustWithThumbnails();
    expect(await loadThumbnail(photo, 22)).toBe(url("/thumbnails/9.png"));
    expect(calls).toContainEqual({
      cmd: "get_thumbnail_source",
      args: { channelId: 11, accessHash: 22, messageId: 5 },
    });
    expect(drawn[0].source.src).toBe(url("/files/5.png"));
    expect(calls).toContainEqual({
      cmd: "save_thumbnail",
      args: { channelId: 11, documentId: 9, image: "UElDVFVSRQ==" },
    });
    expect(cmds(calls).at(-1)).toBe("get_thumbnail");
  });

  test("a thumbnail that can't be drawn is saved as none, so it isn't tried again", async () => {
    const warned = spyOn(console, "warn").mockImplementation(() => {});
    restores.push(() => warned.mockRestore());
    HTMLImageElement.prototype.decode.mockRejectedValue(new Error("bad image"));
    const calls = rustWithThumbnails();

    expect(await loadThumbnail(photo, 22)).toBeNull();
    expect(calls).toContainEqual({
      cmd: "save_thumbnail",
      args: { channelId: 11, documentId: 9, image: "" },
    });
    expect(warned.mock.calls[0][0]).toContain('"photo.png"');

    const again = rustWithThumbnails({ 9: "" });
    expect(await loadThumbnail(photo, 22)).toBeNull();
    expect(cmds(again)).toEqual(["get_thumbnail"]);
  });

  test("a file over 200 MB isn't read into memory, but a video of any size is", async () => {
    const calls = rustWithThumbnails({}, { get_thumbnail_source: null });
    expect(
      await loadThumbnail({ ...photo, size: 200 * MB + 1 }, 22),
    ).toBeNull();
    expect(cmds(calls)).not.toContain("get_thumbnail_source");

    await loadThumbnail({ ...photo, size: 200 * MB }, 22);
    await loadThumbnail({ ...photo, name: "film.mkv", size: 4000 * MB }, 22);
    expect(
      cmds(calls).filter((cmd) => cmd === "get_thumbnail_source"),
    ).toHaveLength(2);
  });

  test("when the file would be too much to download, nothing is saved", async () => {
    const calls = rustWithThumbnails({}, { get_thumbnail_source: null });
    expect(await loadThumbnail(photo, 22)).toBeNull();
    expect(cmds(calls)).not.toContain("save_thumbnail");
  });

  test("an item no longer wanted when its turn comes isn't drawn", async () => {
    const calls = rustWithThumbnails();
    expect(await loadThumbnail(photo, 22, () => false)).toBeNull();
    expect(cmds(calls)).not.toContain("get_thumbnail_source");
  });

  test("thumbnails are drawn one at a time, in the order asked", async () => {
    let release;
    const first = new Promise((resolve) => (release = resolve));
    const calls = rustWithThumbnails(
      {},
      {
        get_thumbnail_source: ({ messageId }) =>
          messageId === 1
            ? first.then(() => "/files/1.png")
            : `/files/${messageId}.png`,
      },
    );
    const a = { ...photo, messageId: 1, documentMessageId: 101 };
    const b = { ...photo, messageId: 2, documentMessageId: 102 };
    const loading = [loadThumbnail(a, 22), loadThumbnail(b, 22)];
    await tick();
    const sources = () =>
      calls
        .filter(({ cmd }) => cmd === "get_thumbnail_source")
        .map(({ args }) => args.messageId);
    expect(sources()).toEqual([1]);

    release();
    expect(await Promise.all(loading)).toEqual([
      url("/thumbnails/101.png"),
      url("/thumbnails/102.png"),
    ]);
    expect(sources()).toEqual([1, 2]);
  });

  test("a thumbnail drawn while another request for it waited isn't drawn again", async () => {
    const calls = rustWithThumbnails();
    const urls = await Promise.all([
      loadThumbnail(photo, 22),
      loadThumbnail(photo, 22),
    ]);
    expect(urls).toEqual([url("/thumbnails/9.png"), url("/thumbnails/9.png")]);
    expect(cmds(calls).filter((cmd) => cmd === "save_thumbnail")).toHaveLength(
      1,
    );
  });

  test("a failed thumbnail doesn't stop the ones after it", async () => {
    const calls = rustWithThumbnails(
      {},
      {
        get_thumbnail_source: ({ messageId }) =>
          messageId === 1
            ? Promise.reject("download failed")
            : `/files/${messageId}.png`,
      },
    );
    const a = { ...photo, messageId: 1, documentMessageId: 101 };
    const b = { ...photo, messageId: 2, documentMessageId: 102 };
    const [failed, loaded] = await Promise.allSettled([
      loadThumbnail(a, 22),
      loadThumbnail(b, 22),
    ]);
    expect(failed).toEqual({ status: "rejected", reason: "download failed" });
    expect(loaded).toEqual({
      status: "fulfilled",
      value: url("/thumbnails/102.png"),
    });
    expect(cmds(calls)).toContain("save_thumbnail");
  });
});

describe("drawing an upload", () => {
  const upload = { id: "t1", name: "photo.png", size: 1000 };

  test("a file being uploaded is drawn from its file as a data URL", async () => {
    const calls = fakeRust({ get_upload_source: "/home/me/photo.png" });
    expect(await drawUpload(upload)).toBe("data:image/png;base64,UElDVFVSRQ==");
    expect(calls).toEqual([{ cmd: "get_upload_source", args: { id: "t1" } }]);
    expect(drawn[0].source.src).toBe(url("/home/me/photo.png"));
  });

  test("a file the window can't draw, or over 200 MB, keeps its icon", async () => {
    const calls = fakeRust({ get_upload_source: "/home/me/file" });
    expect(await drawUpload({ ...upload, name: "notes.txt" })).toBeNull();
    expect(await drawUpload({ ...upload, size: 200 * MB + 1 })).toBeNull();
    expect(calls).toEqual([]);
  });

  test("an upload that already ended keeps its icon", async () => {
    fakeRust({ get_upload_source: null });
    expect(await drawUpload(upload)).toBeNull();
    expect(drawn).toEqual([]);
  });

  test("a failed drawing fails, and the next upload is still drawn", async () => {
    HTMLImageElement.prototype.decode.mockRejectedValueOnce(
      new Error("bad image"),
    );
    fakeRust({ get_upload_source: "/home/me/photo.png" });
    const [failed, drawnNext] = await Promise.allSettled([
      drawUpload(upload),
      drawUpload(upload),
    ]);
    expect(failed.status).toBe("rejected");
    expect(drawnNext.value).toBe("data:image/png;base64,UElDVFVSRQ==");
  });
});
