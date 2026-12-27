import { expect, test } from "bun:test";
import { countryCodes } from "@/lib/country-codes";

// The flag emoji of a two-letter region code: each letter as a regional indicator symbol.
const flagOf = (code) =>
  String.fromCodePoint(
    ...[...code].map((letter) => 0x1f1a5 + letter.charCodeAt(0)),
  );

test("every country has a name and a unique two-letter code", () => {
  const codes = countryCodes.map((country) => country.code);
  expect(codes.length).toBeGreaterThan(200);
  expect(new Set(codes).size).toBe(codes.length);
  for (const country of countryCodes) {
    expect(country.name.trim()).not.toBe("");
    expect(country.code).toMatch(/^[A-Z]{2}$/);
  }
});

test("every country's flag is the flag of its code", () => {
  for (const country of countryCodes) {
    expect(country.emoji).toBe(flagOf(country.code));
  }
});

test("dial codes are a plus and digits, so the phone number Rust gets is valid", () => {
  for (const country of countryCodes) {
    expect(country.dial_code).toMatch(/^\+\d{1,4}$/);
  }
});

test("the Cayman Islands dial +1 345, like the other North American islands", () => {
  const dial = (code) =>
    countryCodes.find((country) => country.code === code)?.dial_code;
  expect(dial("KY")).toBe("+1345");
  expect(dial("AI")).toBe("+1264");
});

test("the countries people pick most are listed with their dial code", () => {
  const dial = (code) =>
    countryCodes.find((country) => country.code === code)?.dial_code;
  expect(dial("IN")).toBe("+91");
  expect(dial("US")).toBe("+1");
  expect(dial("GB")).toBe("+44");
  expect(dial("DE")).toBe("+49");
});
