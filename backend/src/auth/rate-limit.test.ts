import { beforeEach, describe, expect, it } from "vitest";
import { MemoryDb } from "../db/memory";
import { checkAuthRateLimit, extractClientIp } from "./rate-limit";

let db: MemoryDb;

beforeEach(() => {
  db = new MemoryDb();
});

describe("auth-rate-limit", () => {
  it("enforces a 60s per-email cooldown for sign_up, resend, and reset_request", async () => {
    const t0 = 1_700_000_000_000;
    expect(await checkAuthRateLimit(db, { action: "resend", email: "Mona@Example.com", ip: "1.2.3.4", nowMs: t0 })).toEqual({
      allowed: true,
    });

    const second = await checkAuthRateLimit(db, {
      action: "resend",
      email: " mona@example.com ",
      ip: "5.6.7.8",
      nowMs: t0 + 15_000,
    });
    expect(second.allowed).toBe(false);

    // Allowed again in the next minute.
    expect(
      await checkAuthRateLimit(db, { action: "resend", email: "mona@example.com", ip: "5.6.7.8", nowMs: t0 + 60_000 }),
    ).toEqual({ allowed: true });
  });

  it("enforces per-IP burst limits across distinct emails", async () => {
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 10; i++) {
      expect(
        await checkAuthRateLimit(db, { action: "sign_up", email: `u${i}@example.com`, ip: "9.9.9.9", nowMs: t0 + i }),
      ).toEqual({ allowed: true });
    }
    const blocked = await checkAuthRateLimit(db, {
      action: "sign_up",
      email: "u11@example.com",
      ip: "9.9.9.9",
      nowMs: t0 + 100,
    });
    expect(blocked.allowed).toBe(false);
  });

  it("limits password guessing per account, not only per address", async () => {
    const t0 = 1_700_000_000_000;
    // Ten attempts from ten different addresses: the per-IP limit never trips.
    for (let i = 0; i < 10; i++) {
      expect(
        await checkAuthRateLimit(db, { action: "sign_in", email: "target@example.com", ip: `10.0.0.${i}`, nowMs: t0 + i }),
      ).toEqual({ allowed: true });
    }
    // The eleventh attempt against the same account is blocked even from a fresh address.
    const blocked = await checkAuthRateLimit(db, {
      action: "sign_in",
      email: "target@example.com",
      ip: "203.0.113.9",
      nowMs: t0 + 20,
    });
    expect(blocked.allowed).toBe(false);
  });

  it("counts a blocked attempt, so the window keeps tightening", async () => {
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 11; i++) {
      await checkAuthRateLimit(db, { action: "sign_in", email: "a@example.com", ip: `10.0.0.${i}`, nowMs: t0 + i });
    }
    const blocked = await checkAuthRateLimit(db, {
      action: "sign_in",
      email: "a@example.com",
      ip: "10.0.0.99",
      nowMs: t0 + 30,
    });
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });

  it("extracts the client IP from the trusted end of x-forwarded-for", () => {
    // The rightmost entry was added by the platform's proxy; the ones to its left are
    // caller-supplied and forgeable.
    expect(extractClientIp(new Headers({ "x-forwarded-for": "203.0.113.10, 10.0.0.1" }))).toBe("10.0.0.1");
    expect(extractClientIp(new Headers({ "x-forwarded-for": "198.51.100.7" }))).toBe("198.51.100.7");
    expect(extractClientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(extractClientIp(new Headers({ "x-forwarded-for": "not-an-ip" }))).toBe("unknown");
  });

  it("ignores a forged x-forwarded-for entry entirely", () => {
    // A caller that prepends a fake address must not be able to move the bucket.
    expect(extractClientIp(new Headers({ "x-forwarded-for": "1.1.1.1, 203.0.113.10" }))).toBe("203.0.113.10");
  });
});
