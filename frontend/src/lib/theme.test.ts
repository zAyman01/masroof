import { describe, expect, it } from "vitest";
import { resolveTheme } from "./theme";

describe("resolveTheme", () => {
  it("honours an explicit light or dark choice", () => {
    expect(resolveTheme("dark")).toBe("dark");
    expect(resolveTheme("light")).toBe("light");
  });

  it("defaults to light when unset, system, or unknown", () => {
    expect(resolveTheme(null)).toBe("light");
    expect(resolveTheme("system")).toBe("light");
    expect(resolveTheme("garbage")).toBe("light");
  });
});
