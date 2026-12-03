import { describe, expect, it } from "vitest";
import { canAnimateTheme, circleReveal } from "./reveal";

describe("circleReveal", () => {
  it("centres on the button and reaches the farthest corner (top-left button)", () => {
    const c = circleReveal({ left: 0, top: 0, width: 40, height: 40 }, 1000, 800);
    expect(c.cx).toBe(20);
    expect(c.cy).toBe(20);
    expect(c.r).toBeCloseTo(Math.hypot(980, 780), 5);
  });
  it("a bottom-right button reaches the top-left corner", () => {
    const c = circleReveal({ left: 960, top: 760, width: 40, height: 40 }, 1000, 800);
    expect(c).toEqual({ cx: 980, cy: 780, r: Math.hypot(980, 780) });
  });
  it("a centred button reaches any corner", () => {
    expect(circleReveal({ left: 480, top: 380, width: 40, height: 40 }, 1000, 800).r).toBeCloseTo(Math.hypot(500, 400), 5);
  });
});

describe("canAnimateTheme", () => {
  const vt = { startViewTransition() {}, visibilityState: "visible" };
  it("needs the View Transitions API", () => expect(canAnimateTheme({}, false, false)).toBe(false));
  it("skips when the document is hidden", () => expect(canAnimateTheme({ ...vt, visibilityState: "hidden" }, false, false)).toBe(false));
  it("is off under reduced motion", () => expect(canAnimateTheme(vt, true, false)).toBe(false));
  it("skips while a reveal is already running", () => expect(canAnimateTheme(vt, false, true)).toBe(false));
  it("animates otherwise", () => expect(canAnimateTheme(vt, false, false)).toBe(true));
});
