import { isIP } from "node:net";

export type AuthRateLimitAction = "sign_in" | "sign_up" | "resend" | "reset_request" | "confirm" | "reset_complete";

type Rule = { max: number; windowMs: number };

const EMAIL_COOLDOWN_MS = 60_000;
const FIFTEEN_MIN_MS = 15 * 60 * 1000;
const MAX_BUCKETS = 2_000;

const IP_RULES: Record<AuthRateLimitAction, Rule> = {
  sign_in: { max: 20, windowMs: FIFTEEN_MIN_MS },
  sign_up: { max: 10, windowMs: FIFTEEN_MIN_MS },
  resend: { max: 10, windowMs: FIFTEEN_MIN_MS },
  reset_request: { max: 10, windowMs: FIFTEEN_MIN_MS },
  confirm: { max: 20, windowMs: FIFTEEN_MIN_MS },
  reset_complete: { max: 10, windowMs: FIFTEEN_MIN_MS },
};

const EMAIL_COOLDOWN_ACTIONS = new Set<AuthRateLimitAction>(["sign_up", "resend", "reset_request"]);

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

function pruneExpired(nowMs: number): void {
  if (buckets.size <= MAX_BUCKETS) return;
  for (const [k, b] of buckets) {
    if (b.resetAt <= nowMs) buckets.delete(k);
  }
  while (buckets.size > MAX_BUCKETS) {
    const first = buckets.keys().next().value;
    if (first === undefined) break;
    buckets.delete(first);
  }
}

function consumeBucket(
  key: string,
  max: number,
  windowMs: number,
  nowMs: number,
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= nowMs) {
    buckets.set(key, { count: 1, resetAt: nowMs + windowMs });
    return { allowed: true };
  }
  if (existing.count >= max) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)) };
  }
  existing.count += 1;
  return { allowed: true };
}

/**
 * In-process per-email cooldown (60s) and per-IP sliding window for the auth endpoints,
 * preventing page-refresh cooldown bypass and the shared-IP aggregation of a hosting platform
 * against Supabase Auth. The API sees the real client IP through `x-forwarded-for`.
 */
export function checkAuthRateLimit(input: {
  action: AuthRateLimitAction;
  ip?: string;
  email?: string;
  nowMs?: number;
}): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const nowMs = input.nowMs ?? Date.now();
  pruneExpired(nowMs);

  const ip = input.ip && input.ip !== "unknown" ? input.ip : null;
  if (ip) {
    const rule = IP_RULES[input.action];
    const res = consumeBucket(`ip:${input.action}:${ip}`, rule.max, rule.windowMs, nowMs);
    if (!res.allowed) return res;
  }

  if (input.email && EMAIL_COOLDOWN_ACTIONS.has(input.action)) {
    const normalized = input.email.trim().toLowerCase();
    if (normalized) {
      const res = consumeBucket(`email:${input.action}:${normalized}`, 1, EMAIL_COOLDOWN_MS, nowMs);
      if (!res.allowed) return res;
    }
  }

  return { allowed: true };
}

export function extractClientIp(h: { get(name: string): string | null }): string {
  const xff = h.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first && isIP(first)) return first;
  }
  const realIp = h.get("x-real-ip")?.trim();
  if (realIp && isIP(realIp)) return realIp;
  return "unknown";
}

export function resetAuthRateLimits(): void {
  buckets.clear();
}
