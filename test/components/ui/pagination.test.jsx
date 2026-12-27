import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { buttonVariants } from "@/components/ui/button";

function Pages() {
  return (
    <Pagination>
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious href="#1" />
        </PaginationItem>
        <PaginationItem>
          <PaginationLink href="#1">1</PaginationLink>
        </PaginationItem>
        <PaginationItem>
          <PaginationLink href="#2" isActive>
            2
          </PaginationLink>
        </PaginationItem>
        <PaginationItem>
          <PaginationEllipsis />
        </PaginationItem>
        <PaginationItem>
          <PaginationNext href="#3" />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}

test("is a navigation landmark with a list of page links", () => {
  render(<Pages />);
  const nav = screen.getByRole("navigation", { name: "pagination" });
  expect(nav.querySelectorAll("li[data-slot=pagination-item]")).toHaveLength(5);
  expect(screen.getByRole("link", { name: "1" }).getAttribute("href")).toBe(
    "#1",
  );
});

test("only the current page is marked as current and looks like an outline button", () => {
  render(<Pages />);
  const current = screen.getByRole("link", { name: "2" });
  const other = screen.getByRole("link", { name: "1" });
  expect(current.getAttribute("aria-current")).toBe("page");
  expect(current.className).toBe(
    buttonVariants({ size: "icon", variant: "outline" }),
  );
  expect(other.getAttribute("aria-current")).toBeNull();
  expect(other.className).toBe(
    buttonVariants({ size: "icon", variant: "ghost" }),
  );
});

test("previous and next have accessible names and their own targets", () => {
  render(<Pages />);
  const previous = screen.getByRole("link", { name: "Go to previous page" });
  const next = screen.getByRole("link", { name: "Go to next page" });
  expect(previous.textContent).toBe("Previous");
  expect(next.textContent).toBe("Next");
  expect(previous.getAttribute("href")).toBe("#1");
  expect(next.getAttribute("href")).toBe("#3");
});

test("the ellipsis is hidden from screen readers", () => {
  const { container } = render(<Pages />);
  const ellipsis = container.querySelector("[data-slot=pagination-ellipsis]");
  expect(ellipsis.getAttribute("aria-hidden")).toBe("true");
  expect(ellipsis.textContent).toBe("More pages");
});

test("a link rendered as another element keeps only the given classes", () => {
  render(
    <PaginationLink
      render={<button type="button" />}
      className="custom"
      isActive
    >
      4
    </PaginationLink>,
  );
  const button = screen.getByRole("button", { name: "4" });
  expect(button.className).toBe("custom");
  expect(button.getAttribute("aria-current")).toBe("page");
});
