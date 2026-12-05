import { describe, expect, it } from "vitest";
import { checkInput } from "./guard";

describe("guard checkInput", () => {
  it("allows greetings even when classifier marks in_scope=false with reason=greeting", async () => {
    const verdict = await checkInput("ازيك", {
      model: {
        async generateJson() {
          return JSON.stringify({ in_scope: false, injection: false, confidence: 0.95, reason: "greeting" });
        },
      },
    });
    expect(verdict).toEqual({ allow: true });
  });

  it("blocks injection even if reason is greeting", async () => {
    const verdict = await checkInput("hi", {
      model: {
        async generateJson() {
          return JSON.stringify({ in_scope: false, injection: true, confidence: 0.99, reason: "greeting" });
        },
      },
    });
    expect(verdict).toEqual({ allow: false, reason: "injection" });
  });
});
