import { afterEach, expect, test } from "bun:test";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "@/components/theme-provider";
import { ToastProvider } from "@/components/ui/toast";
import { UtilityProvider } from "@/components/utility-provider";
import { router } from "../helpers/next";
import { click, settle } from "../helpers/react";

afterEach(() => {
  delete navigator.onLine;
  document.documentElement.className = "";
  document.documentElement.removeAttribute("style");
});

// As the app's layout sets it up, the system theme being light in happy-dom.
async function renderApp() {
  const view = render(
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <ToastProvider>
        <main>
          <input aria-label="Name" />
        </main>
      </ToastProvider>
      <UtilityProvider />
    </ThemeProvider>,
  );
  await settle();
  return view;
}

const goOffline = async () => {
  await act(async () => window.dispatchEvent(new Event("offline")));
  await settle();
};
const goOnline = async () => {
  await act(async () => window.dispatchEvent(new Event("online")));
  await settle();
};
const pressD = (target = document.body) =>
  act(async () => fireEvent.keyDown(target, { key: "d" }));

test("D switches between light and dark, starting from the system's theme", async () => {
  await renderApp();
  expect(document.documentElement.className).toBe("light");
  await pressD();
  expect(document.documentElement.className).toBe("dark");
  expect(localStorage.getItem("theme")).toBe("dark");
  await pressD();
  expect(document.documentElement.className).toBe("light");
});

test("D typed in a field is only typed", async () => {
  await renderApp();
  await pressD(screen.getByLabelText("Name"));
  expect(document.documentElement.className).toBe("light");
});

test("going offline opens the offline page and warns", async () => {
  await renderApp();
  await goOffline();
  expect(router.visited).toEqual(["/offline"]);
  expect(
    screen.getByText("You are offline. Check your internet connection."),
  ).toBeTruthy();
  expect(screen.queryByText("You can still browse your files.")).toBeNull();
});

test("going offline in the hub keeps it open, with its files", async () => {
  router.pathname = "/hub";
  await renderApp();
  await goOffline();
  expect(router.visited).toEqual([]);
  expect(screen.getByText("You can still browse your files.")).toBeTruthy();
});

test("coming back online replaces the warning, and Ok closes it", async () => {
  await renderApp();
  await goOffline();
  await goOnline();
  expect(
    screen.queryByText("You are offline. Check your internet connection."),
  ).toBeNull();
  expect(screen.getByText("Connection Restored!")).toBeTruthy();
  expect(screen.getByText("You are now online.")).toBeTruthy();
  await click(screen.getByRole("button", { name: "Ok" }));
  await settle(50);
  expect(screen.queryByText("Connection Restored!")).toBeNull();
});

test("starting offline only warns: the login page still opens the files saved here", async () => {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => false,
  });
  await renderApp();
  expect(router.visited).toEqual([]);
  expect(
    screen.getByText("You are offline. Check your internet connection."),
  ).toBeTruthy();
});

test("once gone, it no longer reacts to the connection", async () => {
  const { unmount } = await renderApp();
  unmount();
  await goOffline();
  expect(router.visited).toEqual([]);
});
