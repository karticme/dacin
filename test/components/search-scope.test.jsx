import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import SearchScope from "@/components/search-scope";
import { click } from "../helpers/react";

const scopes = [
  { id: "folder", name: "Trips" },
  { id: "channel", name: "Work" },
];

function renderScope(props = {}) {
  const changes = [];
  render(
    <SearchScope
      query="beach"
      scopes={scopes}
      active="folder"
      onChange={(id) => changes.push(id)}
      {...props}
    />,
  );
  return changes;
}

test("it says what is searched for, and where", () => {
  renderScope();
  expect(screen.getByRole("contentinfo").textContent).toBe(
    "SearchingTripsWorkfor beach",
  );
});

test("the place searched in can be switched, and the current one is pressed", async () => {
  const changes = renderScope();
  const group = screen.getByRole("group", { name: "Where to search" });
  expect(group).toBeTruthy();
  const folder = screen.getByRole("button", { name: "Trips" });
  const channel = screen.getByRole("button", { name: "Work" });
  expect(folder.getAttribute("aria-pressed")).toBe("true");
  expect(channel.getAttribute("aria-pressed")).toBe("false");
  await click(channel);
  expect(changes).toEqual(["channel"]);
});

test("switching keeps the focus in the search field", () => {
  renderScope();
  const pressed = new MouseEvent("mousedown", {
    bubbles: true,
    cancelable: true,
  });
  screen.getByRole("button", { name: "Work" }).dispatchEvent(pressed);
  expect(pressed.defaultPrevented).toBe(true);
});

test("a single place can't be switched", () => {
  renderScope({ scopes: [{ id: "channel", name: "Work" }], active: "channel" });
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("Work")).toBeTruthy();
});
