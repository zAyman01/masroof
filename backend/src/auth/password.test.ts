import { Algorithm, parseOptions } from "@node-rs/argon2";
import { describe, expect, it } from "vitest";
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  validateNewPassword,
  verifyDummyPassword,
  verifyPassword,
} from "./password";

describe("argon2id password hashes", () => {
  it("hashes with the OWASP parameters as argon2id", async () => {
    const hashed = await hashPassword("Mawja7-qmr");
    expect(hashed.startsWith("$argon2id$")).toBe(true);
    const parsed = parseOptions(hashed);
    expect(parsed.algorithm).toBe(Algorithm.Argon2id);
    expect(parsed.memoryCost).toBe(19456);
    expect(parsed.timeCost).toBe(2);
    expect(parsed.parallelism).toBe(1);
  });

  it("uses a fresh salt per hash", async () => {
    const a = await hashPassword("Mawja7-qmr");
    const b = await hashPassword("Mawja7-qmr");
    expect(a).not.toBe(b);
    expect(await verifyPassword(a, "Mawja7-qmr")).toBe(true);
    expect(await verifyPassword(b, "Mawja7-qmr")).toBe(true);
  });

  it("verifies the right password and rejects the wrong one", async () => {
    const hashed = await hashPassword("Mawja7-qmr");
    expect(await verifyPassword(hashed, "Mawja7-qmr")).toBe(true);
    expect(await verifyPassword(hashed, "Mawja7-qmX")).toBe(false);
    expect(await verifyPassword(hashed, "")).toBe(false);
  });

  it("returns false instead of throwing for a malformed hash", async () => {
    expect(await verifyPassword("not-a-hash", "Mawja7-qmr")).toBe(false);
    expect(await verifyPassword("", "Mawja7-qmr")).toBe(false);
  });

  it("ships a usable dummy hash for timing-equalized missing accounts", async () => {
    expect(DUMMY_PASSWORD_HASH.startsWith("$argon2id$")).toBe(true);
    await expect(verifyDummyPassword("anything")).resolves.toBeUndefined();
    expect(await verifyPassword(DUMMY_PASSWORD_HASH, "masroof-dummy-password-for-timing")).toBe(true);
  });
});

describe("validateNewPassword", () => {
  it("rejects a password under 10 characters", () => {
    expect(validateNewPassword("Ab7-xq2mr", "Ab7-xq2mr")).toBe("password_too_short");
  });

  it("rejects a password over 128 characters", () => {
    const long = `Ab7-xq2mr${"z".repeat(120)}`;
    expect(long.length).toBe(129);
    expect(validateNewPassword(long, long)).toBe("password_too_long");
  });

  it("rejects a confirmation that does not match", () => {
    expect(validateNewPassword("Mawja7-qmr", "Mawja7-qmx")).toBe("password_mismatch");
  });

  it("rejects a password below the shared medium floor", () => {
    expect(validateNewPassword("alllowercase", "alllowercase")).toBe("weak_password");
    expect(validateNewPassword("Password123!", "Password123!")).toBe("weak_password");
    expect(validateNewPassword("abcd-7Km9x", "abcd-7Km9x")).toBe("weak_password");
  });

  it("rejects a password containing a context word", () => {
    expect(validateNewPassword("Ahmed-7km9x", "Ahmed-7km9x", { contextWords: ["ahmed"] })).toBe(
      "weak_password",
    );
  });

  it("accepts a medium or strong password", () => {
    expect(validateNewPassword("Mawja7-qmr", "Mawja7-qmr")).toBe("ok");
    expect(validateNewPassword("Mawja7-qmr!x", "Mawja7-qmr!x")).toBe("ok");
    expect(validateNewPassword("مصروف-البيت7", "مصروف-البيت7")).toBe("ok");
  });
});
