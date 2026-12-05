import { describe, expect, it } from "vitest";
import {
  isRecoveryAllowedPath,
  parseRecoveryCookie,
  RECOVERY_TTL_MS,
  recoveryCookieOptions,
  recoveryCookieValue,
} from "./auth-recovery";

describe("auth-recovery", () => {
  it("distinguishes missing, active, expired, and malformed recovery cookies", () => {
    const now = 1_700_000_000_000;
    const val = recoveryCookieValue(now);
    expect(Number(val)).toBe(now + RECOVERY_TTL_MS);

    expect(parseRecoveryCookie(undefined, now)).toBe("none");
    expect(parseRecoveryCookie(val, now + 1000)).toBe("active");
    expect(parseRecoveryCookie(val, now + RECOVERY_TTL_MS)).toBe("expired");
    expect(parseRecoveryCookie(val, now + RECOVERY_TTL_MS + 1)).toBe("expired");
    expect(parseRecoveryCookie("not-a-timestamp", now)).toBe("expired");
  });

  it("allows only reset-password, signout, lang, and PWA shell routes during recovery", () => {
    for (const p of ["/reset-password", "/auth/signout", "/lang", "/offline", "/manifest.webmanifest", "/sw.js"]) {
      expect(isRecoveryAllowedPath(p), p).toBe(true);
    }
    for (const p of ["/", "/dashboard", "/setup", "/login", "/signup", "/forgot-password", "/api/dashboard"]) {
      expect(isRecoveryAllowedPath(p), p).toBe(false);
    }
  });

  it("issues httpOnly cookie options and clears with maxAge=0", () => {
    expect(recoveryCookieOptions(false)).toMatchObject({ httpOnly: true, path: "/" });
    expect(recoveryCookieOptions(false).maxAge).toBeGreaterThan(0);
    expect(recoveryCookieOptions(true).maxAge).toBe(0);
  });
});
