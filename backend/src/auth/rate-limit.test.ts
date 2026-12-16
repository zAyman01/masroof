import { beforeEach, describe, expect, it } from "vitest";
import { checkAuthRateLimit, extractClientIp, resetAuthRateLimits } from "./rate-limit";

beforeEach(() => {
  resetAuthRateLimits();
});

describe("auth-rate-limit", () => {
  it("enforces a 60s per-email cooldown for sign_up, resend, and reset_request", () => {
    const t0 = 1_700_000_000_000;
    expect(checkAuthRateLimit({ action: "resend", email: "Mona@Example.com", ip: "1.2.3.4", nowMs: t0 })).toEqual({
      allowed: true,
    });

    const second = checkAuthRateLimit({ action: "resend", email: " mona@example.com ", ip: "5.6.7.8", nowMs: t0 + 15_000 });
    expect(second).toEqual({ allowed: false, retryAfterSec: 45 });

    // Allowed again after 60s.
    expect(checkAuthRateLimit({ action: "resend", email: "mona@example.com", ip: "5.6.7.8", nowMs: t0 + 60_000 })).toEqual({
      allowed: true,
    });
  });

  it("enforces per-IP burst limits across distinct emails", () => {
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 10; i++) {
      expect(checkAuthRateLimit({ action: "sign_up", email: `u${i}@example.com`, ip: "9.9.9.9", nowMs: t0 + i })).toEqual({
        allowed: true,
      });
    }
    const blocked = checkAuthRateLimit({ action: "sign_up", email: "u11@example.com", ip: "9.9.9.9", nowMs: t0 + 100 });
    expect(blocked.allowed).toBe(false);
  });

  it("extracts valid client IP from x-forwarded-for or x-real-ip", () => {
    expect(extractClientIp(new Headers({ "x-forwarded-for": "203.0.113.10, 10.0.0.1" }))).toBe("203.0.113.10");
    expect(extractClientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(extractClientIp(new Headers({ "x-forwarded-for": "not-an-ip" }))).toBe("unknown");
  });
});
