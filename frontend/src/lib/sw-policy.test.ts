import { describe, expect, it } from "vitest";
import { shouldCache } from "./sw-policy";

const u = (p: string) => new URL(p, "https://masroof.test");

describe("shouldCache", () => {
  it("never caches API responses or app pages", () => {
    expect(shouldCache(u("/api/dashboard"), "GET")).toBe(false);
    expect(shouldCache(u("/dashboard"), "GET")).toBe(false);
    expect(shouldCache(u("/ask"), "GET")).toBe(false);
  });
  it("caches the offline page, static assets, icons and brand files", () => {
    expect(shouldCache(u("/offline"), "GET")).toBe(true);
    expect(shouldCache(u("/_next/static/chunks/a.js"), "GET")).toBe(true);
    expect(shouldCache(u("/icons/icon-192.png"), "GET")).toBe(true);
    expect(shouldCache(u("/brand/mark.svg"), "GET")).toBe(true);
  });
  it("only caches GET", () => {
    expect(shouldCache(u("/offline"), "POST")).toBe(false);
  });
  it("ignores other origins", () => {
    expect(shouldCache(new URL("https://evil.test/icons/x.png"), "GET", "https://masroof.test")).toBe(false);
  });
});
