import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import DeleteModal from "@/components/models/delete-item";
import { click, settle } from "../../helpers/react";

async function renderDialog(props = {}) {
  const calls = [];
  render(
    <DeleteModal
      type="Folder"
      open
      name="Trips"
      onOpenChange={(open) => calls.push(["openChange", open])}
      onDelete={() => calls.push(["delete"])}
      {...props}
    />,
  );
  await settle();
  return calls;
}

test("it asks to confirm deleting the item by name, and warns it is for good", async () => {
  await renderDialog();
  const dialog = screen.getByRole("dialog", { name: "Delete Folder" });
  expect(dialog.textContent).toContain(
    "Are you sure you want to delete Trips ?",
  );
  expect(dialog.textContent).toContain("This action can't be undone.");
  expect(dialog.textContent).not.toContain("Everything inside");
});

test("a folder with contents warns that they go too", async () => {
  await renderDialog({ hasContents: true });
  expect(screen.getByRole("dialog").textContent).toContain(
    "Everything inside will be deleted too. This action can't be undone.",
  );
});

test("without a name it speaks of the item by its type", async () => {
  await renderDialog({ type: "File", name: undefined });
  expect(
    screen.getByRole("dialog", { name: "Delete File" }).textContent,
  ).toContain("delete this file ?");
});

test("delete closes the dialog and deletes", async () => {
  const calls = await renderDialog();
  await click(screen.getByRole("button", { name: "Delete" }));
  expect(calls).toEqual([["openChange", false], ["delete"]]);
});

test("cancel closes the dialog without deleting", async () => {
  const calls = await renderDialog();
  await click(screen.getByRole("button", { name: "Cancel" }));
  expect(calls).toEqual([["openChange", false]]);
});

test("nothing shows while it is closed", async () => {
  await renderDialog({ open: false });
  expect(screen.queryByRole("dialog")).toBeNull();
});
