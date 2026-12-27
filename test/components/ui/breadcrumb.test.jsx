import { expect, test } from "bun:test";
import { render, screen, within } from "@testing-library/react";
import {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

function Trail(props) {
  return (
    <Breadcrumb {...props}>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink href="/">Home</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbEllipsis />
        </BreadcrumbItem>
        <BreadcrumbSeparator>/</BreadcrumbSeparator>
        <BreadcrumbItem>
          <BreadcrumbPage>Photos</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}

test("a breadcrumb is a labelled navigation with a list of items", () => {
  render(<Trail />);
  const nav = screen.getByRole("navigation", { name: "breadcrumb" });
  expect(nav.dataset.slot).toBe("breadcrumb");
  const list = within(nav).getByRole("list");
  expect(list.dataset.slot).toBe("breadcrumb-list");
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((item) => item.dataset.slot),
  ).toEqual(["breadcrumb-item", "breadcrumb-item", "breadcrumb-item"]);
});

test("links point to their page and the current page is marked", () => {
  render(<Trail />);
  const home = screen.getByRole("link", { name: "Home" });
  expect(home.getAttribute("href")).toBe("/");
  expect(home.dataset.slot).toBe("breadcrumb-link");
  const page = screen.getByText("Photos");
  expect(page.getAttribute("aria-current")).toBe("page");
  expect(page.dataset.slot).toBe("breadcrumb-page");
});

test("separators and the ellipsis are hidden from assistive tech", () => {
  const { container } = render(<Trail />);
  const separators = container.querySelectorAll(
    '[data-slot="breadcrumb-separator"]',
  );
  expect(separators).toHaveLength(2);
  for (const separator of separators) {
    expect(separator.getAttribute("aria-hidden")).toBe("true");
  }
  expect(separators[0].querySelector("svg")).not.toBeNull();
  expect(separators[1].textContent).toBe("/");
  const ellipsis = container.querySelector('[data-slot="breadcrumb-ellipsis"]');
  expect(ellipsis.getAttribute("aria-hidden")).toBe("true");
  expect(ellipsis.textContent).toBe("More");
});

test("a link can render as another element and keeps merged classes", () => {
  render(
    <BreadcrumbLink render={<button />} className="font-bold">
      Back
    </BreadcrumbLink>,
  );
  const button = screen.getByRole("button", { name: "Back" });
  expect(button.dataset.slot).toBe("breadcrumb-link");
  expect(button.className).toContain("hover:text-foreground");
  expect(button.className).toContain("font-bold");
});
