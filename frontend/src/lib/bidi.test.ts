import { describe, expect, it } from "vitest";
import { isolate } from "./bidi";
import { fill } from "./insights";

describe("isolate", () => {
  it("wraps a value written the other way from its sentence", () => {
    expect(isolate("Uber", "rtl")).toBe("⁨Uber⁩");
    expect(isolate("قهوة", "ltr")).toBe("⁨قهوة⁩");
  });
  it("leaves same-direction and letterless values alone", () => {
    expect(isolate("قهوة", "rtl")).toBe("قهوة");
    expect(isolate("٣٠٠ ج.م", "rtl")).toBe("٣٠٠ ج.م");
    expect(isolate("300 EGP", "ltr")).toBe("300 EGP");
    expect(isolate("12%", "rtl")).toBe("12%");
  });
});

describe("fill", () => {
  it("isolates an English merchant inside an Arabic sentence, even when the slot leads", () => {
    expect(fill("{merchant} زاد", { merchant: "Carrefour" })).toBe("⁨Carrefour⁩ زاد");
    expect(fill("سعر {merchant} زاد", { merchant: "سوبرماركت" })).toBe("سعر سوبرماركت زاد");
  });
});
