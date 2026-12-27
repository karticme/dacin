import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { act, render, screen } from "@testing-library/react";
import RootLayout, { metadata } from "@/app/layout";
import { toastManager } from "@/components/ui/toast";
import { router } from "../helpers/next";
import { settle } from "../helpers/react";

let consoleError;
beforeEach(() => {
  // Rendering <html> inside Testing Library's <div>, and next-themes' inline script, make React warn.
  consoleError = spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  consoleError.mockRestore();
  delete navigator.onLine;
  window.happyDOM.settings.device.prefersColorScheme = "light";
  // next-themes marks <html>; other test files share this document.
  document.documentElement.removeAttribute("class");
  document.documentElement.removeAttribute("style");
});

async function openLayout(children = <p>Page content</p>) {
  render(<RootLayout>{children}</RootLayout>);
  await settle();
}

test("the app is named Dacin and describes itself", () => {
  expect(metadata).toEqual({
    title: "Dacin",
    description: "Unlimited, encrypted Telegram based storage",
  });
});

test("the page shows inside the layout, in an English document", async () => {
  await openLayout();
  expect(screen.getByText("Page content")).toBeTruthy();
  expect(document.documentElement.lang).toBe("en");
});

test("toasts from any page show at the bottom centre", async () => {
  await openLayout();
  await act(async () => toastManager.add({ title: "Saved" }));
  const toast = await screen.findByText("Saved");
  expect(toast.closest("[data-slot=toast-viewport]").dataset.position).toBe(
    "bottom-center",
  );
});

test.each([["light"], ["dark"]])(
  "the theme follows the system's %s setting",
  async (scheme) => {
    window.happyDOM.settings.device.prefersColorScheme = scheme;
    await openLayout();
    expect(document.documentElement.classList.contains(scheme)).toBe(true);
  },
);

test("losing the connection outside the hub opens the offline page with a warning", async () => {
  await openLayout();
  await act(async () => window.dispatchEvent(new Event("offline")));
  expect(router.visited).toEqual(["/offline"]);
  expect(
    await screen.findByText("You are offline. Check your internet connection."),
  ).toBeTruthy();
});

test("starting offline warns without leaving the page", async () => {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => false,
  });
  await openLayout();
  expect(
    await screen.findByText("You are offline. Check your internet connection."),
  ).toBeTruthy();
  expect(router.visited).toEqual([]);
});
