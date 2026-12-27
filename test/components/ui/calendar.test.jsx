import { expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { Calendar } from "@/components/ui/calendar";
import { click } from "../../helpers/react";

// Local dates, so the tests read the same in every time zone. DayPicker formats in en-US by default.
const JAN_2026 = new Date(2026, 0, 1);
const day = (label) => screen.getByRole("button", { name: new RegExp(label) });
const ymd = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()];

test("a calendar shows one month as a grid, with the days around it", () => {
  const { container } = render(<Calendar defaultMonth={JAN_2026} />);
  const root = container.firstChild;
  expect(root.dataset.slot).toBe("calendar");
  expect(root.dataset.mode).toBe("single");
  expect(root.className).toContain("w-fit");
  expect(screen.getByRole("grid", { name: "January 2026" })).toBeTruthy();
  expect(day("January 15th, 2026")).toBeTruthy();
  const outside = day("December 28th, 2025");
  expect(outside.closest("td").dataset.outside).toBe("true");
});

test("days of other months can be hidden", () => {
  render(<Calendar defaultMonth={JAN_2026} showOutsideDays={false} />);
  expect(
    screen.queryByRole("button", { name: /December 28th, 2025/ }),
  ).toBeNull();
});

test("clicking a day selects it", async () => {
  const picked = [];
  const { rerender } = render(
    <Calendar defaultMonth={JAN_2026} onSelect={(date) => picked.push(date)} />,
  );
  await click(day("January 15th, 2026"));
  expect(picked.map(ymd)).toEqual([[2026, 1, 15]]);
  rerender(
    <Calendar
      defaultMonth={JAN_2026}
      selected={picked[0]}
      onSelect={() => {}}
    />,
  );
  const cell = day("January 15th, 2026").closest("td");
  expect(cell.getAttribute("aria-selected")).toBe("true");
  expect(cell.dataset.selected).toBe("true");
});

test("a range can be picked and its days are marked start, middle and end", async () => {
  const ranges = [];
  render(
    <Calendar
      mode="range"
      defaultMonth={JAN_2026}
      selected={{ from: new Date(2026, 0, 5), to: new Date(2026, 0, 7) }}
      onSelect={(range) => ranges.push(range)}
    />,
  );
  expect(day("January 5th, 2026").closest("td").className).toContain(
    "range-start",
  );
  expect(day("January 6th, 2026").closest("td").className).toContain(
    "range-middle",
  );
  expect(day("January 7th, 2026").closest("td").className).toContain(
    "range-end",
  );
  await click(day("January 10th, 2026"));
  expect(ymd(ranges[0].from)).toEqual([2026, 1, 5]);
  expect(ymd(ranges[0].to)).toEqual([2026, 1, 10]);
});

test("the arrows go to the next and previous month and hide their icons", async () => {
  render(<Calendar defaultMonth={JAN_2026} />);
  const next = screen.getByRole("button", { name: "Go to the Next Month" });
  expect(next.querySelector("svg").getAttribute("aria-hidden")).toBe("true");
  await click(next);
  expect(screen.getByRole("grid", { name: "February 2026" })).toBeTruthy();
  await click(screen.getByRole("button", { name: "Go to the Previous Month" }));
  await click(screen.getByRole("button", { name: "Go to the Previous Month" }));
  expect(screen.getByRole("grid", { name: "December 2025" })).toBeTruthy();
});

test("the month dropdown uses short month names", () => {
  render(
    <Calendar
      captionLayout="dropdown"
      defaultMonth={JAN_2026}
      startMonth={new Date(2025, 0, 1)}
      endMonth={new Date(2027, 11, 1)}
    />,
  );
  const months = screen.getByRole("combobox", { name: "Choose the Month" });
  expect([...months.options].map((option) => option.textContent)).toEqual([
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ]);
  const years = screen.getByRole("combobox", { name: "Choose the Year" });
  expect([...years.options].map((option) => option.value)).toEqual([
    "2025",
    "2026",
    "2027",
  ]);
});

test("today is marked", () => {
  render(<Calendar defaultMonth={JAN_2026} today={new Date(2026, 0, 14)} />);
  const cell = day("January 14th, 2026").closest("td");
  expect(cell.dataset.today).toBe("true");
  expect(cell.className).toContain("*:after:bg-primary");
});

test("class names given by the caller are added to the defaults", () => {
  const { container } = render(
    <Calendar
      className="rounded-xl"
      classNames={{ day: "text-lg", weekday: "uppercase" }}
      defaultMonth={JAN_2026}
    />,
  );
  expect(container.firstChild.className).toContain("rounded-xl");
  const cell = day("January 15th, 2026").closest("td").className.split(" ");
  expect(cell).toContain("size-(--cell-size)");
  expect(cell).toContain("text-lg");
  expect(cell).not.toContain("text-sm");
  const weekday = container.querySelector('th[aria-label="Monday"]');
  expect(weekday.className).toContain("uppercase");
});

test("components given by the caller replace the defaults", () => {
  render(
    <Calendar
      components={{
        Chevron: ({ orientation }) => <span>{orientation}</span>,
      }}
      defaultMonth={JAN_2026}
    />,
  );
  expect(
    screen.getByRole("button", { name: "Go to the Next Month" }).textContent,
  ).toBe("right");
});
