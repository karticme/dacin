import { afterEach, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { ThemeProvider, ThemeToggle } from "@/components/theme-provider";
import { Menu, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { click, settle } from "../helpers/react";

afterEach(() => {
  document.documentElement.className = "";
  document.documentElement.removeAttribute("style");
});

// As the app sets it up: the theme is a class on <html>, and starts as the system's (light in
// happy-dom).
async function openThemeMenu() {
  render(
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <Menu>
        <MenuTrigger>Settings</MenuTrigger>
        <MenuPopup>
          <ThemeToggle />
        </MenuPopup>
      </Menu>
    </ThemeProvider>,
  );
  await settle();
  await click(screen.getByRole("button", { name: "Settings" }));
  await click(screen.getByRole("menuitem", { name: /Theme/ }));
}

const themes = () =>
  screen
    .getAllByRole("menuitemradio")
    .map((item) => [item.textContent, item.getAttribute("aria-checked")]);

test("the theme follows the system's until another is chosen", async () => {
  await openThemeMenu();
  expect(themes()).toEqual([
    ["System", "true"],
    ["Light", "false"],
    ["Dark", "false"],
  ]);
  expect(document.documentElement.className).toBe("light");
});

test("a chosen theme applies at once and is remembered", async () => {
  await openThemeMenu();
  await click(screen.getByRole("menuitemradio", { name: "Dark" }));
  expect(document.documentElement.className).toBe("dark");
  expect(localStorage.getItem("theme")).toBe("dark");
  expect(themes().find(([, checked]) => checked === "true")).toEqual([
    "Dark",
    "true",
  ]);
});

test("a remembered theme is the one checked next time", async () => {
  localStorage.setItem("theme", "light");
  await openThemeMenu();
  expect(themes()[1]).toEqual(["Light", "true"]);
});

test("the theme item shows its shortcut", async () => {
  await openThemeMenu();
  expect(screen.getByRole("menuitem", { name: /Theme/ }).textContent).toBe(
    "ThemeD",
  );
});
