import { describe, expect, it } from "vitest";
import { sanitizeHistory } from "./history";

describe("assistant history sanitization", () => {
  it("drops stale financial details while preserving user intent and the latest message", () => {
    const history = [
      { role: "user" as const, text: "Show my channel balances" },
      { role: "model" as const, text: "Private Vault has 12,345 EGP remaining." },
      { role: "user" as const, text: "What about now?" },
    ];
    const result = sanitizeHistory(history);
    expect(result[0]).toEqual(history[0]);
    expect(result[2]).toEqual(history[2]);
    expect(result[1].text).not.toContain("Private Vault");
    expect(result[1].text).not.toContain("12,345");
    expect(history[1].text).toContain("Private Vault");
  });

  it("retains only fixed clarification or consent prompts from previous answers", () => {
    const result = sanitizeHistory([
      { role: "user", text: "Remember my preference" },
      { role: "model", text: "Your private balance is 900 EGP. Would you like me to remember that?" },
      { role: "user", text: "Yes" },
    ]);
    expect(result[1].text).toBe("Would you like me to remember that?");
    expect(result[2].text).toBe("Yes");
  });

  it("does not carry arbitrary question text or names into a clarification", () => {
    const [result] = sanitizeHistory([{ role: "model", text: "Is Private Vault at 900 EGP the one you mean?" }]);
    expect(result.text).not.toContain("Private Vault");
    expect(result.text).not.toContain("900");
  });
});
