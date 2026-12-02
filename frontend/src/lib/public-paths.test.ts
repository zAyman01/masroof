import { describe, expect, it } from "vitest";
import { isPublicPath } from "./public-paths";

describe("isPublicPath", () => {
  it("allows the marketing site, login and PWA shell files", () => {
    for (const p of ["/", "/login", "/auth/confirm", "/lang", "/offline", "/manifest.webmanifest", "/sw.js"]) expect(isPublicPath(p), p).toBe(true);
  });
  it("guards everything else", () => {
    for (const p of ["/dashboard", "/ask", "/api/entries", "/login/x", "/setup", "/offline/x"]) expect(isPublicPath(p), p).toBe(false);
  });
});
