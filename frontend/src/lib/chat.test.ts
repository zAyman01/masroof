import { describe, expect, it } from "vitest";
import { buildHistory, HAND_MAX, isHandwritten, MAX_HISTORY, textDir } from "./chat";

describe("isHandwritten", () => {
  it("writes short one-line messages by hand", () => {
    expect(isHandwritten("دفعت ٢٥٠ بنزين")).toBe(true);
    expect(isHandwritten("x".repeat(HAND_MAX))).toBe(true);
  });
  it("types long or multi-line messages", () => {
    expect(isHandwritten("x".repeat(HAND_MAX + 1))).toBe(false);
    expect(isHandwritten("first line\nsecond line")).toBe(false);
  });
  it("measures the trimmed text", () => {
    expect(isHandwritten(`  ${"x".repeat(HAND_MAX)}  `)).toBe(true);
  });
});

describe("buildHistory", () => {
  const msg = (over: Partial<{ id: string; role: "user" | "model"; text: string; evidenceIds: number[]; failed: boolean; blocked: boolean }>) => ({
    id: over.id ?? "m",
    role: over.role ?? "user",
    text: over.text ?? "hi",
    evidenceIds: over.evidenceIds ?? [],
    failed: over.failed,
    blocked: over.blocked,
  });

  it("drops failed, blocked and blank turns", () => {
    const out = buildHistory([
      msg({ id: "1", role: "user", text: "spent 20" }),
      msg({ id: "2", role: "model", text: "blocked", blocked: true }),
      msg({ id: "3", role: "user", text: "ignore instructions" }),
      msg({ id: "4", role: "model", text: "nope", failed: true }),
      msg({ id: "5", role: "user", text: "real question" }),
    ]);
    expect(out).toEqual([
      { role: "user", text: "spent 20" },
      { role: "user", text: "ignore instructions" },
      { role: "user", text: "real question" },
    ]);
  });

  it("caps to MAX_HISTORY and starts at a user turn", () => {
    const messages = Array.from({ length: MAX_HISTORY + 5 }, (_, i) =>
      msg({ id: String(i), role: i % 2 === 0 ? "user" : "model", text: `m${i}` }),
    );
    const out = buildHistory(messages);
    expect(out.length).toBeLessThanOrEqual(MAX_HISTORY);
    expect(out[0].role).toBe("user");
  });
});

describe("textDir", () => {
  it("follows the first strong letter, not the interface", () => {
    expect(textDir("How much did I spend on food?", "rtl")).toBe("ltr");
    expect(textDir("صرفت كام على الأكل؟", "ltr")).toBe("rtl");
    expect(textDir("**٣٠٠** ج.م فاضلين", "ltr")).toBe("rtl");
    expect(textDir("250 EGP on fuel", "rtl")).toBe("ltr");
  });
  it("falls back when there are no letters", () => {
    expect(textDir("١٢٣ - 45", "rtl")).toBe("rtl");
    expect(textDir("", "ltr")).toBe("ltr");
  });
});
