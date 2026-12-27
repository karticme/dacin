import { expect, test } from "bun:test";
import { act, render, screen } from "@testing-library/react";
import {
  AnchoredToastProvider,
  ToastProvider,
  anchoredToastManager,
  toastManager,
} from "@/components/ui/toast";
import { click, settle } from "../../helpers/react";

const toasts = () => [
  ...document.querySelectorAll("[data-slot=toast-viewport] > *"),
];

async function show(options, providerProps) {
  render(<ToastProvider {...providerProps} />);
  let id;
  await act(async () => {
    id = toastManager.add({ timeout: 0, ...options });
  });
  await settle();
  return id;
}

test("a toast shows its title and description in the corner viewport", async () => {
  await show({ title: "Uploaded", description: "photo.jpg is in the cloud" });
  const viewport = document.querySelector("[data-slot=toast-viewport]");
  expect(viewport.dataset.position).toBe("bottom-right");
  expect(toasts()).toHaveLength(1);
  expect(screen.getByText("Uploaded").dataset.slot).toBe("toast-title");
  expect(screen.getByText("photo.jpg is in the cloud").dataset.slot).toBe(
    "toast-description",
  );
});

test("long titles stop at two lines and long words break", async () => {
  await show({ title: "a".repeat(300), description: "b".repeat(300) });
  const title = document.querySelector("[data-slot=toast-title]");
  const description = document.querySelector("[data-slot=toast-description]");
  expect(title.classList.contains("line-clamp-2")).toBe(true);
  expect(title.classList.contains("break-all")).toBe(true);
  expect(description.classList.contains("break-all")).toBe(true);
});

test("each type gets an icon, a plain toast none, and loading a moving loader", async () => {
  render(<ToastProvider />);
  await act(async () => {
    toastManager.add({ title: "Plain", timeout: 0 });
    toastManager.add({ title: "Saved", type: "success", timeout: 0 });
    toastManager.add({ title: "Saving", type: "loading", timeout: 0 });
  });
  await settle();
  const icon = (title) =>
    toasts()
      .find((toast) => toast.textContent === title)
      .querySelector("[data-slot=toast-icon]");
  expect(icon("Plain")).toBeNull();
  expect(icon("Saved").querySelector("svg")).not.toBeNull();
  expect(icon("Saving").querySelectorAll("rect")).toHaveLength(9);
  expect(screen.getByText("Saving").classList.contains("shimmer")).toBe(true);
});

test("closing a toast removes it and tells its owner", async () => {
  const closed = [];
  const id = await show({ title: "Copied", onClose: () => closed.push(1) });
  await act(async () => toastManager.close(id));
  await settle(50);
  expect(screen.queryByText("Copied")).toBeNull();
  expect(closed).toEqual([1]);
});

test("a toast goes away by itself after its timeout", async () => {
  await show({ title: "Brief", timeout: 30 });
  expect(screen.getByText("Brief")).toBeTruthy();
  await settle(300);
  expect(screen.queryByText("Brief")).toBeNull();
});

test("an action button runs its handler", async () => {
  const undone = [];
  await show({
    title: "Deleted",
    actionProps: { children: "Undo", onClick: () => undone.push(1) },
  });
  const undo = screen.getByRole("button", { name: "Undo" });
  expect(undo.dataset.slot).toBe("toast-action");
  await click(undo);
  expect(undone).toEqual([1]);
});

test("the viewport sits where the provider says", async () => {
  await show({ title: "Top" }, { position: "top-center" });
  expect(
    document.querySelector("[data-slot=toast-viewport]").dataset.position,
  ).toBe("top-center");
  expect(toasts()[0].dataset.position).toBe("top-center");
});

test("updating a toast replays its animation, alternating so it restarts", async () => {
  const id = await show({ title: "Uploading", type: "success" });
  const root = () => toasts()[0];
  expect(root().className).not.toContain("animate-toast-");
  await act(async () => toastManager.update(id, { title: "Uploaded" }));
  await settle();
  const first = [...root().classList].find((c) =>
    c.startsWith("animate-toast-"),
  );
  await act(async () => toastManager.update(id, { title: "Uploaded again" }));
  await settle();
  const second = [...root().classList].find((c) =>
    c.startsWith("animate-toast-"),
  );
  expect(first).toMatch(/^animate-toast-success-(odd|even)$/);
  expect(second).toMatch(/^animate-toast-success-(odd|even)$/);
  expect(second).not.toBe(first);

  await act(async () =>
    toastManager.update(id, { title: "Failed", type: "error" }),
  );
  await settle();
  expect(root().className).toMatch(/animate-toast-error-(odd|even)/);
});

test("an anchored toast shows next to its anchor, only when it has one", async () => {
  render(
    <AnchoredToastProvider>
      <button type="button">Copy link</button>
    </AnchoredToastProvider>,
  );
  const anchor = screen.getByRole("button", { name: "Copy link" });
  await act(async () => {
    anchoredToastManager.add({ title: "Lost", timeout: 0 });
    anchoredToastManager.add({
      title: "Copied",
      timeout: 0,
      positionerProps: { anchor },
      data: { tooltipStyle: true },
    });
  });
  await settle();
  expect(screen.queryByText("Lost")).toBeNull();
  const popup = screen.getByText("Copied").closest("[data-slot=toast-popup]");
  expect(popup.closest("[data-slot=toast-positioner]")).not.toBeNull();
  expect(popup.classList.contains("rounded-md")).toBe(true);
  // The tooltip style shows the title alone, without an icon or description.
  expect(popup.querySelector("[data-slot=toast-icon]")).toBeNull();
});
