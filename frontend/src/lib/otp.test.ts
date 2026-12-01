import { describe, expect, it } from "vitest";
import { applyOtp, otpCode, submitGate } from "./otp";

const empty = () => ["", "", "", "", "", ""];

describe("applyOtp", () => {
  it("a typed digit fills its cell and moves focus on", () => {
    expect(applyOtp(empty(), 0, "4")).toEqual({ cells: ["4", "", "", "", "", ""], focus: 1 });
  });
  it("a typed digit replaces what was in the cell", () => {
    expect(applyOtp(["1", "2", "", "", "", ""], 1, "7").cells).toEqual(["1", "7", "", "", "", ""]);
  });
  it("a pasted or autofilled code fills every cell and focuses the last", () => {
    expect(applyOtp(empty(), 0, "123456")).toEqual({ cells: ["1", "2", "3", "4", "5", "6"], focus: 5 });
  });
  it("several digits fill from the cell onward", () => {
    expect(applyOtp(empty(), 2, "98")).toEqual({ cells: ["", "", "9", "8", "", ""], focus: 4 });
  });
  it("strips separators and spaces from pasted codes", () => {
    expect(applyOtp(empty(), 0, "123-456").cells.join("")).toBe("123456");
    expect(applyOtp(empty(), 0, "123 456").cells.join("")).toBe("123456");
    expect(applyOtp(empty(), 0, " 12 34 56\n").cells.join("")).toBe("123456");
  });
  it("accepts Arabic-Indic digits from an Arabic keyboard", () => {
    expect(applyOtp(empty(), 0, "١٢٣٤٥٦").cells.join("")).toBe("123456");
  });
  it("drops digits past the sixth cell", () => {
    expect(applyOtp(empty(), 0, "12345678")).toEqual({ cells: ["1", "2", "3", "4", "5", "6"], focus: 5 });
    expect(applyOtp(empty(), 4, "789").cells).toEqual(["", "", "", "", "7", "8"]);
  });
  it("typing into a filled cell replaces its digit (the input reports old + new)", () => {
    expect(applyOtp(["3", "", "", "", "", ""], 0, "37")).toEqual({ cells: ["7", "", "", "", "", ""], focus: 1 });
  });
  it("letters change nothing and keep focus", () => {
    expect(applyOtp(empty(), 0, "ab")).toEqual({ cells: empty(), focus: 0 });
  });
  it("empty input clears the cell and keeps focus there", () => {
    expect(applyOtp(["1", "2", "3", "", "", ""], 2, "")).toEqual({ cells: ["1", "2", "", "", "", ""], focus: 2 });
  });
  it("focus goes to the next empty cell, else the last", () => {
    expect(applyOtp(["", "", "", "4", "5", ""], 0, "12").focus).toBe(2);
    expect(applyOtp(["1", "2", "3", "4", "5", ""], 5, "6").focus).toBe(5);
  });
  it("does not mutate its input", () => {
    const c = empty();
    applyOtp(c, 0, "1");
    expect(c).toEqual(empty());
  });
});

describe("otpCode", () => {
  it("is null until all six cells are filled", () => {
    expect(otpCode(empty())).toBeNull();
    expect(otpCode(["1", "2", "3", "4", "5", ""])).toBeNull();
  });
  it("is the six-digit string once full", () => {
    expect(otpCode(["1", "2", "3", "4", "5", "6"])).toBe("123456");
  });
});

describe("submitGate", () => {
  it("lets one verification through until released (paste + autofill completing twice submits once)", () => {
    const gate = submitGate();
    const full = applyOtp(["", "", "", "", "", ""], 0, "123456").cells;
    const submitted: string[] = [];
    for (let i = 0; i < 2; i++) {
      const code = otpCode(full);
      if (code && gate.enter()) submitted.push(code);
    }
    expect(submitted).toEqual(["123456"]);
    gate.release();
    expect(gate.enter()).toBe(true);
  });
});
