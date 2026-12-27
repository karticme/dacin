import { afterEach, expect, spyOn, test } from "bun:test";
import { act, render, screen } from "@testing-library/react";
import Offline from "@/app/offline/page";
import { router } from "../../helpers/next";
import { click } from "../../helpers/react";

function setOnline(online) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => online,
  });
}

afterEach(() => {
  // Drops the override so navigator.onLine reads happy-dom's own value again.
  delete navigator.onLine;
});

const goOnline = () =>
  act(async () => window.dispatchEvent(new Event("online")));

test("the page says the connection is lost", () => {
  render(<Offline />);
  expect(screen.getByText("No Internet Connection")).toBeTruthy();
  expect(
    screen.getByText(
      "You are currently offline. Please check your internet connection and try again.",
    ),
  ).toBeTruthy();
});

test("refreshing once the connection is back opens the hub", async () => {
  setOnline(true);
  render(<Offline />);
  await click(screen.getByRole("button", { name: "Refresh" }));
  expect(router.visited).toEqual(["/hub"]);
});

test("refreshing while still offline reloads the page and stays on it", async () => {
  setOnline(false);
  const refresh = spyOn(router, "refresh");
  try {
    render(<Offline />);
    await click(screen.getByRole("button", { name: "Refresh" }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(router.visited).toEqual([]);
  } finally {
    refresh.mockRestore();
  }
});

test("the hub opens by itself when the connection comes back", async () => {
  render(<Offline />);
  await goOnline();
  expect(router.visited).toEqual(["/hub"]);
});

test("after the page closes, a returning connection doesn't navigate", async () => {
  const { unmount } = render(<Offline />);
  unmount();
  await goOnline();
  expect(router.visited).toEqual([]);
});
