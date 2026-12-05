import { describe, expect, it } from "vitest";
import { utf8ByteLength, validateNewPassword } from "./password";

describe("password validation", () => {
  it("accepts valid passwords between 8 chars and 72 UTF-8 bytes", () => {
    expect(validateNewPassword("abcdefgh", "abcdefgh")).toBe("ok");
    expect(validateNewPassword("a".repeat(72), "a".repeat(72))).toBe("ok");
    // 36 Arabic letters = 72 UTF-8 bytes.
    const arabic72 = "أ".repeat(36);
    expect(utf8ByteLength(arabic72)).toBe(72);
    expect(validateNewPassword(arabic72, arabic72)).toBe("ok");
  });

  it("rejects short passwords", () => {
    expect(validateNewPassword("1234567", "1234567")).toBe("password_too_short");
  });

  it("rejects passwords exceeding 72 UTF-8 bytes (including multi-byte Arabic/emoji)", () => {
    expect(validateNewPassword("a".repeat(73), "a".repeat(73))).toBe("password_too_long");
    const arabic74 = "أ".repeat(37);
    expect(utf8ByteLength(arabic74)).toBe(74);
    expect(validateNewPassword(arabic74, arabic74)).toBe("password_too_long");
    const emoji76 = "🔑".repeat(19);
    expect(utf8ByteLength(emoji76)).toBe(76);
    expect(validateNewPassword(emoji76, emoji76)).toBe("password_too_long");
  });

  it("rejects mismatched confirmation", () => {
    expect(validateNewPassword("abcdefgh", "abcdefgi")).toBe("password_mismatch");
  });
});
