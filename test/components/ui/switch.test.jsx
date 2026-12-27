import { expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Switch } from "@/components/ui/switch";
import { click, settle } from "../../helpers/react";

test("clicking switches it on and off", async () => {
  const changes = [];
  render(
    <Switch
      aria-label="Sync"
      onCheckedChange={(checked) => changes.push(checked)}
    />,
  );
  const sync = screen.getByRole("switch", { name: "Sync" });
  expect(sync.dataset.slot).toBe("switch");
  expect(sync.getAttribute("aria-checked")).toBe("false");
  await click(sync);
  expect(sync.getAttribute("aria-checked")).toBe("true");
  expect(
    sync.querySelector("[data-slot=switch-thumb]").hasAttribute("data-checked"),
  ).toBe(true);
  await click(sync);
  expect(changes).toEqual([true, false]);
});

test("Enter and Space switch it from the keyboard", async () => {
  render(<Switch aria-label="Sync" />);
  const sync = screen.getByRole("switch", { name: "Sync" });
  await act(async () => fireEvent.keyDown(sync, { key: "Enter" }));
  await settle();
  expect(sync.getAttribute("aria-checked")).toBe("true");
  await act(async () => {
    fireEvent.keyDown(sync, { key: " " });
    fireEvent.keyUp(sync, { key: " " });
  });
  await settle();
  expect(sync.getAttribute("aria-checked")).toBe("false");
});

test("a controlled switch only shows the state it is given", async () => {
  const changes = [];
  render(
    <Switch
      aria-label="Sync"
      checked
      onCheckedChange={(checked) => changes.push(checked)}
    />,
  );
  const sync = screen.getByRole("switch", { name: "Sync" });
  await click(sync);
  expect(changes).toEqual([false]);
  expect(sync.getAttribute("aria-checked")).toBe("true");
});

test("a disabled switch doesn't change", async () => {
  render(<Switch aria-label="Sync" disabled className="mt-2" />);
  const sync = screen.getByRole("switch", { name: "Sync" });
  expect(sync.classList.contains("mt-2")).toBe(true);
  await click(sync);
  expect(sync.getAttribute("aria-checked")).toBe("false");
});
