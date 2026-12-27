import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import SearchUploadTray from "@/components/search-upload-tray";
import { isMac } from "@/lib/utils";
import { click, type } from "../helpers/react";

function renderTray(props = {}) {
  const calls = [];
  render(
    <SearchUploadTray
      onUpload={() => calls.push(["upload"])}
      onCreateFolder={(name) => calls.push(["createFolder", name])}
      {...props}
    />,
  );
  return calls;
}

// The buttons only show icons: Upload, New folder, then Search while it is closed, then Clear.
function buttons() {
  const all = screen.getAllByRole("button");
  const [upload, folder] = all;
  return {
    upload,
    folder,
    search: all.length === 4 ? all[2] : null,
    clear: all.at(-1),
  };
}

const field = () => screen.getByPlaceholderText("Search items");

const pressSearchShortcut = () =>
  act(async () =>
    fireEvent.keyDown(document.body, {
      key: "k",
      [isMac ? "metaKey" : "ctrlKey"]: true,
    }),
  );

test("the upload button asks for an upload", async () => {
  const calls = renderTray();
  await click(buttons().upload);
  expect(calls).toEqual([["upload"]]);
});

test("the folder button creates a folder with the name given", async () => {
  const calls = renderTray();
  await click(buttons().folder);
  expect(
    screen.getByRole("dialog", { name: "Create New Folder" }),
  ).toBeTruthy();
  await type(screen.getByPlaceholderText("Personal"), "Photos");
  await click(screen.getByRole("button", { name: "Create" }));
  expect(calls).toEqual([["createFolder", "Photos"]]);
});

test("the search opens on its button, into the field", async () => {
  renderTray();
  expect(buttons().clear.disabled).toBe(true);
  await click(buttons().search);
  expect(document.activeElement).toBe(field());
  expect(buttons().search).toBeNull();
  expect(buttons().clear.disabled).toBe(false);
});

test("clear first empties the field, then closes the search", async () => {
  renderTray();
  await click(buttons().search);
  await type(field(), "beach");
  expect(field().value).toBe("beach");
  await click(buttons().clear);
  expect(field().value).toBe("");
  expect(buttons().clear.disabled).toBe(false);
  await click(buttons().clear);
  expect(buttons().clear.disabled).toBe(true);
  expect(buttons().search).not.toBeNull();
});

test("Escape empties the field and leaves the search", async () => {
  renderTray();
  await click(buttons().search);
  await type(field(), "beach");
  await act(async () => fireEvent.keyDown(field(), { key: "Escape" }));
  expect(field().value).toBe("");
  expect(document.activeElement).not.toBe(field());
  expect(buttons().clear.disabled).toBe(true);
});

test("Escape that ends typing composed text leaves the search as it is", async () => {
  renderTray();
  await click(buttons().search);
  await type(field(), "かな");
  await act(async () =>
    fireEvent.keyDown(field(), { key: "Escape", isComposing: true }),
  );
  expect(field().value).toBe("かな");
  expect(buttons().clear.disabled).toBe(false);
});

test("the search shortcut opens the search", async () => {
  renderTray();
  await pressSearchShortcut();
  expect(document.activeElement).toBe(field());
  expect(buttons().clear.disabled).toBe(false);
});

test("while disabled, nothing can be uploaded, created or searched", async () => {
  renderTray({ disabled: true });
  const { upload, folder, search } = buttons();
  expect([upload.disabled, folder.disabled, search.disabled]).toEqual([
    true,
    true,
    true,
  ]);
  await pressSearchShortcut();
  expect(document.activeElement).not.toBe(field());
  expect(buttons().clear.disabled).toBe(true);
});

test("a search the caller keeps is shown, and changes go to the caller", async () => {
  const changes = [];
  function Page() {
    const [query, setQuery] = useState("sea");
    return (
      <SearchUploadTray
        searchQuery={query}
        onSearchQueryChange={(value) => {
          changes.push(value);
          setQuery(value);
        }}
      />
    );
  }
  render(<Page />);
  expect(field().value).toBe("sea");
  await click(buttons().search);
  await type(field(), "seal");
  await click(buttons().clear);
  expect(changes).toEqual(["seal", ""]);
  expect(field().value).toBe("");
});

test("the icon-only buttons are named for screen readers", async () => {
  renderTray();
  for (const name of [
    "Upload Files",
    "Create New Folder",
    "Search",
    "Close search",
  ]) {
    expect(screen.getByRole("button", { name })).toBeTruthy();
  }
  await click(screen.getByRole("button", { name: "Search" }));
  await type(field(), "trip");
  expect(screen.getByRole("button", { name: "Clear search" })).toBeTruthy();
});
