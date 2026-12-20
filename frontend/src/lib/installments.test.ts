import { describe, expect, it } from "vitest";
import { namedDate, progressWindow, rowStatusKey } from "./installments";

describe("progressWindow", () => {
  const cases: Array<[string, number, number, { expanded?: boolean }, ReturnType<typeof progressWindow>]> = [
    ["a short plan whole", 6, 2, {}, { start: 0, count: 6, long: false }],
    ["a long plan around the next unpaid row", 60, 10, {}, { start: 6, count: 10, long: true }],
    ["the start of a long plan", 60, 0, {}, { start: 0, count: 10, long: true }],
    ["the end of a long plan", 60, 59, {}, { start: 50, count: 10, long: true }],
    ["an expanded long plan", 60, 10, { expanded: true }, { start: 0, count: 60, long: true }],
  ];
  it.each(cases)("shows %s", (_label, total, paid, options, expected) => {
    expect(progressWindow(total, paid, options)).toEqual(expected);
  });
});

describe("namedDate", () => {
  it("writes English with a named month", () => {
    expect(namedDate("2027-04-12", "en")).toBe("12 Apr 2027");
  });

  it("writes Arabic with a named month and Latin digits", () => {
    const text = namedDate("2027-04-12", "ar");
    expect(text).toContain("2027");
    expect(text).toContain("12");
    expect(text).not.toContain("Apr");
  });

  it("leaves a malformed date alone", () => {
    expect(namedDate("not-a-date", "en")).toBe("not-a-date");
  });
});

describe("rowStatusKey", () => {
  it.each([
    ["unpaid", "daftarUnpaid"],
    ["partially_paid", "daftarPartial"],
    ["settled", "daftarSettled"],
  ] as const)("labels %s", (status, key) => {
    expect(rowStatusKey(status)).toBe(key);
  });
});
