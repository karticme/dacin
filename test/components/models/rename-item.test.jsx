import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import RenameModal from "@/components/models/rename-item";
import { click, settle, type } from "../../helpers/react";

async function renderDialog(props = {}) {
  const calls = [];
  render(
    <RenameModal
      type="File"
      open
      name="report.final.pdf"
      onOpenChange={(open) => calls.push(["openChange", open])}
      onRename={(name) => calls.push(["rename", name])}
      {...props}
    />,
  );
  await settle();
  return { calls, input: screen.getByRole("textbox") };
}

test("a file's name is edited without its extension, which stays", async () => {
  const { calls, input } = await renderDialog();
  expect(screen.getByRole("dialog", { name: "Rename File" })).toBeTruthy();
  expect(input.value).toBe("report.final");
  expect(screen.getByText(".pdf")).toBeTruthy();
  await type(input, "  summary  ");
  await click(screen.getByRole("button", { name: "Rename" }));
  expect(calls).toEqual([
    ["openChange", false],
    ["rename", "summary.pdf"],
  ]);
});

test("a file without an extension is edited whole", async () => {
  const { calls, input } = await renderDialog({ name: "README" });
  expect(input.value).toBe("README");
  await type(input, "NOTES");
  await click(screen.getByRole("button", { name: "Rename" }));
  expect(calls.at(-1)).toEqual(["rename", "NOTES"]);
});

test("a folder's whole name is edited, dots and all", async () => {
  const { calls, input } = await renderDialog({ type: "Folder", name: "v1.2" });
  expect(screen.getByText("Give your folder a new name.")).toBeTruthy();
  expect(input.value).toBe("v1.2");
  await type(input, "v1.3");
  await click(screen.getByRole("button", { name: "Rename" }));
  expect(calls.at(-1)).toEqual(["rename", "v1.3"]);
});

test("a channel says whether it is encrypted", async () => {
  await renderDialog({ type: "Channel", name: "Work", encrypted: true });
  expect(screen.getByText("This channel is Encrypted.")).toBeTruthy();
});

test("a channel says when it isn't encrypted", async () => {
  await renderDialog({ type: "Channel", name: "Work" });
  expect(screen.getByText("This channel is not Encrypted.")).toBeTruthy();
});

test("files and folders say nothing about encryption", async () => {
  await renderDialog();
  expect(screen.queryByText(/Encrypted/)).toBeNull();
});

test("a blank name can't be saved", async () => {
  const { calls, input } = await renderDialog();
  await type(input, "  ");
  expect(screen.getByRole("button", { name: "Rename" }).disabled).toBe(true);
  expect(calls).toEqual([]);
});

test("cancel closes the dialog without renaming", async () => {
  const { calls } = await renderDialog();
  await click(screen.getByRole("button", { name: "Cancel" }));
  expect(calls).toEqual([["openChange", false]]);
});
