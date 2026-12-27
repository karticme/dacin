import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import AddFolderModal from "@/components/models/add-folder";
import { click, type } from "../../helpers/react";

async function open() {
  const created = [];
  render(
    <AddFolderModal onCreate={(name) => created.push(name)}>
      <button>New folder</button>
    </AddFolderModal>,
  );
  await click(screen.getByRole("button", { name: "New folder" }));
  return created;
}

test("a folder is created with its name trimmed, and the dialog closes", async () => {
  const created = await open();
  await type(screen.getByPlaceholderText("Personal"), "  Photos  ");
  await click(screen.getByRole("button", { name: "Create" }));
  expect(created).toEqual(["Photos"]);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a blank name can't be created", async () => {
  const created = await open();
  await type(screen.getByPlaceholderText("Personal"), "   ");
  expect(screen.getByRole("button", { name: "Create" }).disabled).toBe(true);
  expect(created).toEqual([]);
});

test("cancel closes the dialog without creating anything", async () => {
  const created = await open();
  await click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(created).toEqual([]);
});
