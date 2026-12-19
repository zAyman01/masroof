import { describe, expect, it } from "vitest";
import { isAuthEntryPath, isPublicPath } from "./public-paths";

describe("isPublicPath", () => {
  it("allows the marketing site, auth entry pages, and PWA shell files", () => {
    for (const p of [
      "/",
      "/login",
      "/signup",
      "/forgot-password",
      "/auth/confirm",
      "/lang",
      "/offline",
      "/manifest.webmanifest",
      "/sw.js",
    ]) {
      expect(isPublicPath(p), p).toBe(true);
    }
  });
  it("treats an unknown path as public", () => {
    // The router does not know the path on the first render of a statically exported page.
    // A profile probe fired at that moment answers 401 and signs the visitor out.
    expect(isPublicPath("")).toBe(true);
  });
  it("guards everything else", () => {
    for (const p of ["/dashboard", "/ask", "/api/entries", "/login/x", "/setup", "/reset-password", "/offline/x"]) {
      expect(isPublicPath(p), p).toBe(false);
    }
  });
  it("identifies auth entry pages", () => {
    for (const p of ["/login", "/signup", "/forgot-password", "/reset-password"]) {
      expect(isAuthEntryPath(p), p).toBe(true);
    }
    expect(isAuthEntryPath("/dashboard")).toBe(false);
  });
});
