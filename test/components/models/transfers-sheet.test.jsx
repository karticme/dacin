import { expect, test } from "bun:test";
import { render, screen, within } from "@testing-library/react";
import TransfersDrawer from "@/components/models/transfers-sheet";
import { click, settle } from "../../helpers/react";

const KB = 1024;
const running = {
  id: "t1",
  kind: "upload",
  name: "video.mp4",
  size: 2 * KB,
  status: "running",
  percent: 50,
};
const queued = {
  id: "t2",
  kind: "upload",
  name: "notes.txt",
  size: 3 * KB,
  status: "queued",
};
const uploaded = {
  id: "t3",
  kind: "upload",
  name: "photo.png",
  size: 4 * KB,
  status: "done",
  thumbnail: "data:image/png;base64,AAAA",
};
const downloaded = { ...uploaded, id: "t4", kind: "download", thumbnail: null };
const cancelled = { ...queued, id: "t5", name: "old.zip", status: "cancelled" };
const failed = {
  ...queued,
  id: "t6",
  name: "big.iso",
  status: "failed",
  error: "Not enough space",
};

async function renderDrawer(transfers, props = {}) {
  const calls = [];
  const record = (name) => (value) => calls.push([name, value]);
  render(
    <TransfersDrawer
      transfers={transfers}
      open
      onOpenChange={record("openChange")}
      onCancel={record("cancel")}
      onClear={() => calls.push(["clear"])}
      {...props}
    >
      <div>Transfers row</div>
    </TransfersDrawer>,
  );
  await settle();
  return calls;
}

// The rows of the transfers named `name`. A name is drawn in two parts, so its paragraph is found.
const rows = (name) =>
  screen
    .getAllByText(
      (_, element) => element.tagName === "P" && element.textContent === name,
    )
    .map((element) => element.closest("div.w-full.flex.items-center"));
const row = (name) => rows(name)[0];

test("while files go up, the drawer says so and lets the app be used", async () => {
  await renderDrawer([running, queued]);
  const drawer = screen.getByRole("dialog", { name: "Uploading" });
  expect(drawer.textContent).toContain(
    "You can keep using Dacin in the meantime.",
  );
  // Clearing waits until nothing is going on.
  expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
});

test("a running transfer shows how far it got", async () => {
  await renderDrawer([running]);
  const progress = screen.getByRole("progressbar", { name: "video.mp4" });
  expect(progress.getAttribute("aria-valuenow")).toBe("50");
  expect(row("video.mp4").textContent).toContain("1 KB / 2 KB");
  expect(row("video.mp4").textContent).toContain("50%");
});

test("a transfer that just started shows 0 B done", async () => {
  await renderDrawer([{ ...running, percent: 0 }]);
  expect(row("video.mp4").textContent).toContain("0 B / 2 KB");
});

test("each finished or waiting transfer says how it stands", async () => {
  await renderDrawer([queued, uploaded, downloaded, cancelled, failed]);
  expect(row("notes.txt").textContent).toContain("Waiting · 3 KB");
  const [up, down] = rows("photo.png");
  expect(up.textContent).toContain("Uploaded · 4 KB");
  expect(down.textContent).toContain("Downloaded · 4 KB");
  expect(row("old.zip").textContent).toContain("Cancelled");
  expect(row("big.iso").textContent).toContain("Not enough space");
  expect(screen.queryAllByRole("progressbar")).toHaveLength(0);
});

test("a transfer shows its file's thumbnail, or the icon of its type", async () => {
  await renderDrawer([uploaded, downloaded, queued]);
  const [withThumbnail, withoutThumbnail] = rows("photo.png");
  expect(withThumbnail.querySelector("img").getAttribute("src")).toBe(
    "data:image/png;base64,AAAA",
  );
  expect(withoutThumbnail.querySelector("img").getAttribute("src")).toBe(
    "/item-thumbnails/image.webp",
  );
  expect(row("notes.txt").querySelector("img").getAttribute("src")).toBe(
    "/item-thumbnails/text_file.webp",
  );
});

test("a transfer still going on can be cancelled, a finished one can't", async () => {
  const calls = await renderDrawer([running, queued, uploaded]);
  await click(screen.getByRole("button", { name: "Cancel notes.txt" }));
  expect(calls).toEqual([["cancel", "t2"]]);
  expect(screen.getByRole("button", { name: "Cancel video.mp4" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Cancel photo.png" })).toBeNull();
});

test("once nothing is going on, the transfers can be cleared", async () => {
  const calls = await renderDrawer([uploaded, failed]);
  const drawer = screen.getByRole("dialog", { name: "Transfers" });
  expect(drawer.textContent).toContain("Nothing in progress.");
  await click(within(drawer).getByRole("button", { name: "Clear" }));
  expect(calls).toEqual([["clear"]]);
});

test("the drawer of downloads is named after them", async () => {
  await renderDrawer([{ ...running, kind: "download" }]);
  expect(screen.getByRole("dialog", { name: "Downloading" })).toBeTruthy();
});

test("close closes the drawer, and the trigger opens it", async () => {
  const calls = await renderDrawer([uploaded], { open: false });
  expect(screen.queryByRole("dialog")).toBeNull();
  await click(screen.getByText("Transfers row"));
  expect(calls).toEqual([["openChange", true]]);
});

test("the drawer opens on its Close button, so Enter can't cancel a transfer", async () => {
  const calls = await renderDrawer([running]);
  await settle(50);
  const close = screen.getByRole("button", { name: "Close" });
  expect(document.activeElement).toBe(close);
  await click(close);
  expect(calls).toEqual([["openChange", false]]);
});
