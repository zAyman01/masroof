import { describe, expect, it } from "vitest";
import { isConfirmation } from "./confirm";

describe("isConfirmation", () => {
  it("accepts short confirmations in Arabic and English", () => {
    for (const yes of ["yes", "ok", "sure", "أيوه", "تمام", "ماشي", "سجلها"]) {
      expect(isConfirmation(yes), yes).toBe(true);
    }
  });

  it("rejects longer or ambiguous text", () => {
    expect(isConfirmation("تمام، جبت أوبر بـ250")).toBe(false);
    expect(isConfirmation("yes please also add coffee")).toBe(false);
    expect(isConfirmation("")).toBe(false);
  });
});
