import { describe, expect, it } from "vitest";
import {
  contextWordsFromEmail,
  isPasswordAccepted,
  passwordStrength,
  PASSWORD_MAX_CHARS,
  PASSWORD_MIN_CHARS,
} from "./password-strength";

describe("passwordStrength", () => {
  it("is weak and names the rule when shorter than the floor", () => {
    const result = passwordStrength("Ab7-xq2");
    expect(result.level).toBe("weak");
    expect(result.unmet).toContain("length");
  });

  it("is weak when longer than the ceiling", () => {
    const result = passwordStrength("Ab7-xq2m".padEnd(PASSWORD_MAX_CHARS + 1, "z"));
    expect(result.level).toBe("weak");
    expect(result.unmet).toContain("length");
  });

  it("requires three character classes", () => {
    const result = passwordStrength("alllowercase");
    expect(result.level).toBe("weak");
    expect(result.unmet).toEqual(["variety"]);
  });

  it("rejects sequential runs and repeated characters", () => {
    expect(passwordStrength("abcd-7Km9x").unmet).toContain("patterns");
    expect(passwordStrength("xaaaa-7Km9").unmet).toContain("patterns");
    expect(passwordStrength("9876-xKm2p").unmet).toContain("patterns");
  });

  it("rejects common passwords including decorated variants", () => {
    expect(passwordStrength("Password123!").unmet).toContain("common");
    expect(passwordStrength("qwertyuiop").unmet).toContain("common");
    expect(passwordStrength("Masroof@2026").unmet).toContain("common");
  });

  it("rejects a password containing a context word", () => {
    expect(passwordStrength("Ahmed-7km9x", { contextWords: ["ahmed"] }).unmet).toContain("personal");
    expect(passwordStrength("Karma-7km9x", { contextWords: ["ahmed"] }).level).toBe("medium");
  });

  it("calls a clean 10-character password medium", () => {
    expect(passwordStrength("Mawja7-qmr").level).toBe("medium");
    expect(passwordStrength("k7m-vq92xprt").level).toBe("medium");
  });

  it("calls a long mixed password strong", () => {
    expect(passwordStrength("Mawja7-qmr!x").level).toBe("strong");
    expect(passwordStrength("k7m-vq92xprt-kq2").level).toBe("strong");
  });

  it("counts Arabic letters as one letter class", () => {
    expect(passwordStrength("مصروف-البيت7").level).toBe("medium");
    expect(passwordStrength("مصروف-البيت7x").level).toBe("strong");
    expect(passwordStrength("مصروفالبيت7").unmet).toEqual(["variety"]);
  });

  it("exposes the floor the API enforces", () => {
    expect(isPasswordAccepted("Mawja7-qmr")).toBe(true);
    expect(isPasswordAccepted("Mawja7-qmr", { contextWords: ["mawja"] })).toBe(false);
    expect(isPasswordAccepted("short")).toBe(false);
  });
});

describe("contextWordsFromEmail", () => {
  it("extracts the local part and its tokens", () => {
    expect(contextWordsFromEmail("ahmed.mostafa@example.com")).toEqual(["ahmed.mostafa", "ahmed", "mostafa"]);
  });

  it("ignores tiny fragments and non-addresses", () => {
    expect(contextWordsFromEmail("ab@example.com")).toEqual([]);
    expect(contextWordsFromEmail("")).toEqual([]);
  });
});

describe("password constraints", () => {
  it("keeps the floor above the old minimum", () => {
    expect(PASSWORD_MIN_CHARS).toBeGreaterThanOrEqual(8);
  });
});
