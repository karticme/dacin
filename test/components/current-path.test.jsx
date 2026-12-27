import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import CurrentPath from "@/components/current-path";
import { click } from "../helpers/react";

const breadcrumbs = [
  { id: "", name: "Work" },
  { id: "d1", name: "Trips" },
  { id: "d2", name: "2026" },
];

function renderPath(props = {}) {
  const visited = [];
  render(
    <CurrentPath
      breadcrumbs={breadcrumbs}
      onNavigate={(id) => visited.push(id)}
      {...props}
    />,
  );
  return visited;
}

test("the path shows the channel and each folder down to the open one", () => {
  renderPath();
  const path = screen.getByRole("navigation", { name: "breadcrumb" });
  expect(path.textContent).toBe("WorkTrips2026");
  expect(screen.getByText("2026").getAttribute("aria-current")).toBe("page");
  expect(screen.getByText("Trips").getAttribute("aria-current")).toBeNull();
});

test("a folder on the path opens it, the channel opens the top level", async () => {
  const visited = renderPath();
  await click(screen.getByText("Trips"));
  await click(screen.getByText("Work"));
  expect(visited).toEqual(["d1", ""]);
});

test("the open folder isn't a link to itself", async () => {
  const visited = renderPath();
  await click(screen.getByText("2026"));
  expect(visited).toEqual([]);
});

test("items can be dropped on each folder of the path, the one under them is marked", () => {
  renderPath({ dropTargetId: "d1" });
  const place = (name) => screen.getByText(name).closest("[data-drop-folder]");
  expect(place("Work").dataset.dropFolder).toBe("");
  expect(place("Trips").dataset.dropFolder).toBe("d1");
  expect(place("Trips").dataset.dropTarget).toBe("true");
  expect(place("Work").dataset.dropTarget).toBeUndefined();
});

test("without a path the bar stays, empty", () => {
  const { container } = render(<CurrentPath breadcrumbs={[]} />);
  expect(container.querySelector("footer")).not.toBeNull();
  expect(screen.queryByRole("navigation")).toBeNull();
});
