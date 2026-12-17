import { describe, expect, it } from "vitest";
import { createRedactor } from "./redact";

describe("createRedactor", () => {
  it("masks an email address", () => {
    const { redact } = createRedactor();
    expect(redact("write to mona@example.com please")).toBe("write to [EMAIL_1] please");
  });

  it("masks a phone number", () => {
    const { redact } = createRedactor();
    expect(redact("call 01012345678")).toBe("call [PHONE_1]");
  });

  it("masks an international phone number", () => {
    const { redact } = createRedactor();
    expect(redact("+201001234567")).toBe("[PHONE_1]");
  });

  it("masks an Egyptian national id", () => {
    const { redact } = createRedactor();
    expect(redact("id 29805120101234")).toBe("id [ID_1]");
  });

  it("masks an IBAN", () => {
    const { redact } = createRedactor();
    expect(redact("EG380019000500000000263180002")).toBe("[IBAN_1]");
  });

  it("masks a card number that passes the Luhn check", () => {
    const { redact } = createRedactor();
    expect(redact("4111111111111111")).toBe("[CARD_1]");
  });

  it("leaves a number that is not a card alone", () => {
    const { redact } = createRedactor();
    expect(redact("paid 125000 piasters")).toBe("paid 125000 piasters");
    expect(redact("spent 12345678901 on rent")).toBe("spent 12345678901 on rent");
  });

  it("leaves ordinary text alone", () => {
    const { redact } = createRedactor();
    expect(redact("I paid 250 for groceries at Carrefour")).toBe("I paid 250 for groceries at Carrefour");
    expect(redact("")).toBe("");
  });

  it("gives the same value the same placeholder", () => {
    const { redact } = createRedactor();
    const out = redact("mona@example.com and mona@example.com and other@example.com");
    expect(out).toBe("[EMAIL_1] and [EMAIL_1] and [EMAIL_2]");
  });

  it("puts the original text back", () => {
    const { redact, restore } = createRedactor();
    const original = "email mona@example.com or call 01012345678";
    expect(restore(redact(original))).toBe(original);
  });

  it("restores only what it redacted", () => {
    const { redact, restore } = createRedactor();
    const redacted = redact("mona@example.com");
    expect(restore(`[EMAIL_1] and [EMAIL_2]`)).toBe("mona@example.com and [EMAIL_2]");
  });
});
