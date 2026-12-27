import { expect, test } from "bun:test";
import { render, screen, within } from "@testing-library/react";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function Files(props) {
  return (
    <Table {...props}>
      <TableCaption>Recent files</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Size</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow data-state="selected">
          <TableCell>notes.txt</TableCell>
          <TableCell className="text-right">2 KB</TableCell>
        </TableRow>
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell>Total</TableCell>
          <TableCell>2 KB</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  );
}

test("renders an accessible table named by its caption", () => {
  render(<Files />);
  const table = screen.getByRole("table", { name: "Recent files" });
  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((th) => th.textContent),
  ).toEqual(["Name", "Size"]);
  expect(within(table).getAllByRole("row")).toHaveLength(3);
  expect(within(table).getByRole("cell", { name: "notes.txt" })).toBeTruthy();
});

test("every part carries its slot", () => {
  const { container } = render(<Files />);
  for (const slot of [
    "table-container",
    "table",
    "table-caption",
    "table-header",
    "table-body",
    "table-footer",
    "table-row",
    "table-head",
    "table-cell",
  ]) {
    expect(container.querySelector(`[data-slot=${slot}]`)).not.toBeNull();
  }
});

test("the table sits in a scrolling container that carries the variant", () => {
  const { container } = render(<Files variant="card" className="min-w-96" />);
  const wrapper = container.querySelector("[data-slot=table-container]");
  expect(wrapper.dataset.variant).toBe("card");
  expect(wrapper.classList.contains("overflow-x-auto")).toBe(true);
  // className and other props go to the table itself, not the container.
  const table = screen.getByRole("table");
  expect(table.classList.contains("min-w-96")).toBe(true);
  expect(wrapper.classList.contains("min-w-96")).toBe(false);
});

test("the variant is default when none is given", () => {
  const { container } = render(<Files />);
  expect(
    container.querySelector("[data-slot=table-container]").dataset.variant,
  ).toBe("default");
});

test("cells take extra classes", () => {
  render(<Files />);
  expect(
    screen
      .getAllByRole("cell", { name: "2 KB" })[0]
      .classList.contains("text-right"),
  ).toBe(true);
});
