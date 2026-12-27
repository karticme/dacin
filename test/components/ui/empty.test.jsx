import { expect, test } from "bun:test";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

test("an empty state renders its parts with their slots", () => {
  const { container } = render(
    <Empty>
      <EmptyHeader>
        <EmptyMedia>
          <svg />
        </EmptyMedia>
        <EmptyTitle>No files</EmptyTitle>
        <EmptyDescription>Drop files here to upload them.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <button>Upload</button>
      </EmptyContent>
    </Empty>,
  );
  expect(
    [...container.querySelectorAll("[data-slot]")].map((el) => el.dataset.slot),
  ).toEqual([
    "empty",
    "empty-header",
    "empty-media",
    "empty-title",
    "empty-description",
    "empty-content",
  ]);
  expect(screen.getByText("No files")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Upload" })).toBeTruthy();
});

test("the default media shows its child once, without the stacked cards", () => {
  const { container } = render(
    <EmptyMedia>
      <svg data-testid="art" />
    </EmptyMedia>,
  );
  const media = container.querySelector('[data-slot="empty-media"]');
  expect(media.dataset.variant).toBe("default");
  expect(screen.getAllByTestId("art")).toHaveLength(1);
  expect(media.querySelectorAll('[aria-hidden="true"]')).toHaveLength(0);
  expect(media.lastElementChild.className).toContain("bg-transparent");
});

test("the icon media adds two decorative cards behind the icon", () => {
  const { container } = render(
    <EmptyMedia variant="icon">
      <svg data-testid="art" />
    </EmptyMedia>,
  );
  const media = container.querySelector('[data-slot="empty-media"]');
  expect(media.dataset.variant).toBe("icon");
  expect(screen.getAllByTestId("art")).toHaveLength(1);
  const decor = media.querySelectorAll('[aria-hidden="true"]');
  expect(decor).toHaveLength(2);
  expect(decor[0].className).toContain("-rotate-10");
  expect(decor[1].className).toContain("rotate-10");
  expect(media.lastElementChild.className).toContain("size-9");
});

test("className is merged into the parts", () => {
  render(
    <Empty className="py-4">
      <EmptyTitle className="text-lg">Nothing</EmptyTitle>
    </Empty>,
  );
  const title = screen.getByText("Nothing").className.split(" ");
  expect(title).toContain("text-lg");
  expect(title).not.toContain("text-xl");
  const empty = screen.getByText("Nothing").parentElement.className.split(" ");
  expect(empty).toContain("py-4");
  expect(empty).not.toContain("py-12");
});

test("the media's own props go on it once, so a click runs once", () => {
  let clicks = 0;
  const { container } = render(
    <EmptyMedia id="art" variant="icon" onClick={() => clicks++}>
      <svg data-testid="icon" />
    </EmptyMedia>,
  );
  expect(container.querySelectorAll("#art")).toHaveLength(1);
  expect(container.querySelector("#art").dataset.slot).toBe("empty-media");
  fireEvent.click(screen.getByTestId("icon"));
  expect(clicks).toBe(1);
});
