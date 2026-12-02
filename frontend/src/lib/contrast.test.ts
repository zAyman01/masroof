import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrastRatio, readTokens } from "./contrast";

const css = readFileSync(fileURLToPath(new URL("../app/globals.css", import.meta.url)), "utf8");

describe("contrastRatio", () => {
  it("is 21 for black on white and 1 for equal colours", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contrastRatio("#f4e9c8", "#f4e9c8")).toBeCloseTo(1, 5);
  });
  it("is symmetric", () => {
    expect(contrastRatio("#2a241a", "#f4e9c8")).toBeCloseTo(contrastRatio("#f4e9c8", "#2a241a"), 5);
  });
});

describe("readTokens", () => {
  it("reads only the named block's hex custom properties", () => {
    const sample = ":root { --paper: #f4e9c8; --x: 1rem; }\n.dark { --paper: #1d1910; }";
    expect(readTokens(sample, ":root")).toEqual({ paper: "#f4e9c8" });
    expect(readTokens(sample, ".dark")).toEqual({ paper: "#1d1910" });
  });
});

describe("ledger tokens in globals.css", () => {
  for (const block of [":root", ".dark"] as const) {
    const tk = readTokens(css, block);
    for (const fg of ["ink", "ink-2", "green", "margin", "amber", "blue", "stamp"]) {
      it(`${block}: ${fg} on paper is at least 4.5:1`, () => {
        expect(contrastRatio(tk[fg], tk.paper)).toBeGreaterThanOrEqual(4.5);
      });
    }
    it(`${block}: note-ink on note is at least 4.5:1`, () => {
      expect(contrastRatio(tk["note-ink"], tk.note)).toBeGreaterThanOrEqual(4.5);
    });
    it(`${block}: green on green-soft is at least 4.5:1 (selected filters, badges)`, () => {
      expect(contrastRatio(tk.green, tk["green-soft"])).toBeGreaterThanOrEqual(4.5);
    });
    it(`${block}: pencil on paper is at least 3:1 (display-size unlit words)`, () => {
      expect(contrastRatio(tk.pencil, tk.paper)).toBeGreaterThanOrEqual(3);
    });
  }
});
