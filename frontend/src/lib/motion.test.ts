import { describe, expect, it } from "vitest";
import { countAt, inkClip, variants } from "./motion";

describe("inkClip", () => {
  it("hides from the inline-start edge: right in RTL, left in LTR", () => {
    expect(inkClip("rtl", 0)).toBe("inset(-10% -2% -20% 100%)");
    expect(inkClip("ltr", 0)).toBe("inset(-10% 100% -20% -2%)");
  });
  it("shows the same full rectangle in both directions", () => {
    expect(inkClip("rtl", 1)).toBe("inset(-10% -2% -20% 0%)");
    expect(inkClip("ltr", 1)).toBe("inset(-10% -2% -20% 0%)");
  });
});

describe("variants", () => {
  for (const kind of ["ink", "pen", "stamp", "settle"] as const) {
    for (const dir of ["rtl", "ltr"] as const) {
      it(`${kind} (${dir}) under reduced motion starts at its final state`, () => {
        const v = variants(kind, { dir, reduced: true });
        expect(v.initial).toEqual(v.animate);
      });
    }
    it(`${kind} animates when motion is allowed`, () => {
      const v = variants(kind, { dir: "rtl", reduced: false });
      expect(v.initial).not.toEqual(v.animate);
    });
  }
  it("ink starts clipped from the direction's start edge", () => {
    expect((variants("ink", { dir: "ltr", reduced: false }).initial as { clipPath: string }).clipPath).toBe(inkClip("ltr", 0));
    expect((variants("ink", { dir: "rtl", reduced: false }).initial as { clipPath: string }).clipPath).toBe(inkClip("rtl", 0));
  });
});

describe("countAt", () => {
  it("runs from 0 to the target", () => {
    expect(countAt(31800, 0)).toBe(0);
    expect(countAt(31800, 1)).toBe(31800);
  });
  it("eases out: past half way at half time", () => {
    expect(countAt(31800, 0.5)).toBeGreaterThan(15900);
  });
  it("is integer and monotonic", () => {
    let last = -1;
    for (let p = 0; p <= 1.0001; p += 0.05) {
      const v = countAt(31800, Math.min(p, 1));
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });
  it("clamps progress outside 0..1 and handles negative targets", () => {
    expect(countAt(500, 2)).toBe(500);
    expect(countAt(500, -1)).toBe(0);
    expect(countAt(-500, 1)).toBe(-500);
  });
});
