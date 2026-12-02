import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

describe("safeNext", () => {
  it("keeps a local path", () => expect(safeNext("/dashboard")).toBe("/dashboard"));
  it("keeps a local path with a query", () => expect(safeNext("/ask?x=1")).toBe("/ask?x=1"));
  it.each([
    ["//evil.com"],
    ["https://evil.com"],
    [String.raw`/\evil.com`],
    ["/\t/evil.com"],
    ["/\n/evil.com"],
    ["/\r/evil.com"],
    [null],
    [""],
    ["dashboard"],
  ])("rejects %j", (v) => expect(safeNext(v)).toBe("/"));
});
