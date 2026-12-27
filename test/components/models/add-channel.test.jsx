import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import AddChannelModal from "@/components/models/add-channel";
import { click, type } from "../../helpers/react";

async function open() {
  const created = [];
  render(<AddChannelModal onCreate={(...channel) => created.push(channel)} />);
  // The trigger is the only button until the dialog opens.
  await click(screen.getByRole("button"));
  return created;
}

test("a channel is encrypted unless told otherwise, its name trimmed, and the dialog closes", async () => {
  const created = await open();
  expect(
    screen.getByRole("dialog", { name: "Create New Channel" }),
  ).toBeTruthy();
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
  await type(screen.getByPlaceholderText("Personal"), "  Work  ");
  await click(screen.getByRole("button", { name: "Create" }));
  expect(created).toEqual([["Work", true]]);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a channel can be created without encryption", async () => {
  const created = await open();
  await type(screen.getByPlaceholderText("Personal"), "Shared");
  // Through its label: in happy-dom a click on the switch inside it toggles it twice.
  await click(screen.getByText("Encrypt files"));
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
  await click(screen.getByRole("button", { name: "Create" }));
  expect(created).toEqual([["Shared", false]]);
});

test("a blank name can't be created", async () => {
  const created = await open();
  await type(screen.getByPlaceholderText("Personal"), "   ");
  expect(screen.getByRole("button", { name: "Create" }).disabled).toBe(true);
  expect(created).toEqual([]);
});

test("cancel closes the dialog, and it opens empty again", async () => {
  const created = await open();
  await type(screen.getByPlaceholderText("Personal"), "Draft");
  await click(screen.getByText("Encrypt files"));
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
  await click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(created).toEqual([]);
  await click(screen.getByRole("button"));
  expect(screen.getByPlaceholderText("Personal").value).toBe("");
  expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
});

test("the icon-only trigger is named for screen readers", () => {
  render(<AddChannelModal />);
  expect(screen.getByRole("button", { name: "Add Channel" })).toBeTruthy();
});
