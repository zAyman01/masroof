import { isIP } from "node:net";
import type { Db } from "../db/client";

export type AuthRateLimitAction =
  | "sign_in"
  | "sign_up"
  | "resend"
  | "reset_request"
  | "confirm"
  | "reset_complete"
  | "change_password";

type Rule = { max: number; windowMs: number };

const FIFTEEN_MIN_MS = 15 * 60 * 1000;
const EMAIL_COOLDOWN_MS = 60_000;

/** Per-IP burst limits: how many requests one address may make per action. */
const IP_RULES: Record<AuthRateLimitAction, Rule> = {
  sign_in: { max: 20, windowMs: FIFTEEN_MIN_MS },
  sign_up: { max: 10, windowMs: FIFTEEN_MIN_MS },
  resend: { max: 10, windowMs: FIFTEEN_MIN_MS },
  reset_request: { max: 10, windowMs: FIFTEEN_MIN_MS },
  confirm: { max: 20, windowMs: FIFTEEN_MIN_MS },
  reset_complete: { max: 10, windowMs: FIFTEEN_MIN_MS },
  change_password: { max: 10, windowMs: FIFTEEN_MIN_MS },
};

/**
 * Per-account limits. A per-IP limit alone cannot stop a distributed guess against one account:
 * every attempt can come from a different address. `null` means the action has no account limit.
 */
const EMAIL_RULES: Record<AuthRateLimitAction, Rule | null> = {
  sign_in: { max: 10, windowMs: FIFTEEN_MIN_MS },
  sign_up: null,
  resend: null,
  reset_request: null,
  confirm: null,
  reset_complete: { max: 10, windowMs: FIFTEEN_MIN_MS },
  change_password: { max: 5, windowMs: FIFTEEN_MIN_MS },
};

/** Actions that accept one request per email per minute. */
const EMAIL_COOLDOWN_ACTIONS = new Set<AuthRateLimitAction>(["sign_up", "resend", "reset_request"]);

export type AuthRateLimitResult = { allowed: true } | { allowed: false; retryAfterSec: number };

function windowIndex(nowMs: number, windowMs: number): number {
  return Math.floor(nowMs / windowMs);
}

function windowEndSec(nowMs: number, windowMs: number): number {
  return Math.ceil(((windowIndex(nowMs, windowMs) + 1) * windowMs) / 1000);
}

function retryAfterSec(nowMs: number, windowMs: number): number {
  return Math.max(1, Math.ceil(((windowIndex(nowMs, windowMs) + 1) * windowMs - nowMs) / 1000));
}

async function consume(
  db: Db,
  key: string,
  max: number,
  windowMs: number,
  nowMs: number,
): Promise<AuthRateLimitResult> {
  let count: number;
  try {
    count = await db.bumpCounter(key, windowEndSec(nowMs, windowMs));
  } catch (e) {
    // A counter-store failure must never take sign-in offline. Supabase's own abuse protection
    // still applies on top, so failing open here is the availability-first trade-off.
    console.error(`auth rate limit counter failed ${e instanceof Error ? e.name : typeof e}`);
    return { allowed: true };
  }
  if (count > max) return { allowed: false, retryAfterSec: retryAfterSec(nowMs, windowMs) };
  return { allowed: true };
}

/**
 * Per-email cooldown and per-IP/per-account limits for the auth endpoints.
 *
 * The counters live in Postgres (`usage_counters`), like the endpoint rate limits. They used to
 * be an in-process map, which meant every counter was lost when the service restarted - and a
 * free hosting tier sleeps after 15 idle minutes, so a password guesser got a fresh budget every
 * time the service woke up.
 */
export async function checkAuthRateLimit(
  db: Db,
  input: { action: AuthRateLimitAction; ip?: string; email?: string; nowMs?: number },
): Promise<AuthRateLimitResult> {
  const nowMs = input.nowMs ?? Date.now();
  const ip = input.ip && input.ip !== "unknown" ? input.ip : null;
  const email = input.email?.trim().toLowerCase() || null;

  if (ip) {
    const rule = IP_RULES[input.action];
    const res = await consume(
      db,
      `auth:${input.action}:ip:${ip}:${windowIndex(nowMs, rule.windowMs)}`,
      rule.max,
      rule.windowMs,
      nowMs,
    );
    if (!res.allowed) return res;
  }

  if (email) {
    const accountRule = EMAIL_RULES[input.action];
    if (accountRule) {
      const res = await consume(
        db,
        `auth:${input.action}:email:${email}:${windowIndex(nowMs, accountRule.windowMs)}`,
        accountRule.max,
        accountRule.windowMs,
        nowMs,
      );
      if (!res.allowed) return res;
    }

    if (EMAIL_COOLDOWN_ACTIONS.has(input.action)) {
      const res = await consume(
        db,
        `auth:${input.action}:cooldown:${email}:${windowIndex(nowMs, EMAIL_COOLDOWN_MS)}`,
        1,
        EMAIL_COOLDOWN_MS,
        nowMs,
      );
      if (!res.allowed) return res;
    }
  }

  return { allowed: true };
}

/**
 * The client IP the API sees behind the hosting platform's proxy.
 *
 * The rightmost entry of `x-forwarded-for` was added by the closest trusted proxy; everything to
 * its left was supplied by the caller and can be forged. The previous implementation read the
 * leftmost entry, which let a caller rotate its own rate-limit bucket at will by varying the
 * header - the one control that stood between a scripted guess and the account.
 */
export function extractClientIp(h: { get(name: string): string | null }): string {
  const xff = h.get("x-forwarded-for");
  if (xff) {
    const entries = xff
      .split(",")
      .map((value) => value.trim())
      .filter((value) => isIP(value));
    const last = entries[entries.length - 1];
    if (last) return last;
  }
  const realIp = h.get("x-real-ip")?.trim();
  if (realIp && isIP(realIp)) return realIp;
  return "unknown";
}
