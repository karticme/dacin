import { expect, test } from "bun:test";
import { formatDate, formatFileSize } from "@/lib/formats";

test("a size is shown in the largest unit that keeps it above 1, to one decimal", () => {
  expect(formatFileSize(1)).toBe("1 B");
  expect(formatFileSize(1023)).toBe("1023 B");
  expect(formatFileSize(1024)).toBe("1 KB");
  expect(formatFileSize(1536)).toBe("1.5 KB");
  expect(formatFileSize(12.4 * 1024 * 1024)).toBe("12.4 MB");
  expect(formatFileSize(3 * 1024 ** 3)).toBe("3 GB");
  expect(formatFileSize(2 * 1024 ** 4)).toBe("2 TB");
});

test("sizes past terabytes stay in terabytes", () => {
  expect(formatFileSize(3 * 1024 ** 5)).toBe("3072 TB");
});

test("a size given as text is read as a number", () => {
  expect(formatFileSize("2048")).toBe("2 KB");
});

test("no size, a zero, a negative or a non-number shows nothing", () => {
  for (const bytes of [0, null, undefined, -5, NaN, "abc", ""]) {
    expect(formatFileSize(bytes)).toBe("");
  }
});

test("a date shows day, short month, year and the time", () => {
  // Made in local time, so the output doesn't depend on the time zone. ICU versions join the date
  // and time with ", " or " at ".
  const date = new Date(2026, 2, 6, 14, 30);
  expect(formatDate(date)).toMatch(/^06 Mar 2026(,| at) 14:30$/);
  expect(formatDate(date.getTime())).toBe(formatDate(date));
  expect(formatDate(date.toISOString())).toBe(formatDate(date));
});

test("no date shows nothing, and text that isn't a date is shown as it is", () => {
  expect(formatDate("")).toBe("");
  expect(formatDate(null)).toBe("");
  expect(formatDate(0)).toBe("");
  expect(formatDate("yesterday")).toBe("yesterday");
});
