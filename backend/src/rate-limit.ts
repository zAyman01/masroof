import type { Db } from "./db/client";
import { todayCairo } from "./lib/today";

const MINUTE_MS = 60_000;

export type RatePolicyName = "agent" | "parse_text" | "parse_audio" | "entries" | "evidence" | "ai_ip" | "note_read";

export type RatePolicy = {
  /** Requests allowed in one clock minute. */
  minute: number;
  /** Requests allowed per Cairo calendar day. Omit for a minute-only burst limit. */
  day?: number;
};

/** Per-user limits for every paid or write endpoint, plus the global AI burst per IP. */
export const RATE_LIMITS: Readonly<Record<RatePolicyName, RatePolicy>> = {
  agent: { minute: 60, day: 500 },
  parse_text: { minute: 30, day: 200 },
  parse_audio: { minute: 30, day: 150 },
  entries: { minute: 60, day: 500 },
  evidence: { minute: 20, day: 150 },
  ai_ip: { minute: 120 },
  /**
   * Reading a stored note is the one way the model sees the user's free text. It is deliberate
   * and rare, so the ceiling is low: enough for a conversation about a few records, not enough
   * to walk the whole ledger.
   */
  note_read: { minute: 10, day: 30 },
};

export type RateDecision =
  | { allowed: true }
  | { allowed: false; retryAfterSec: number; scope: "minute" | "day"; policy: RatePolicyName };

function cairoOffsetMs(instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return asUtc - instant.getTime();
}

/** Seconds until the next Africa/Cairo calendar midnight, always at least 1. */
export function secondsUntilCairoMidnight(now: Date): number {
  const [y, m, d] = todayCairo(now).split("-").map(Number);
  const nextUtcMidnight = Date.UTC(y, m - 1, d + 1);
  // Two passes: the offset at the boundary can differ from the offset now near a DST change.
  const guess = nextUtcMidnight - cairoOffsetMs(now);
  const actual = nextUtcMidnight - cairoOffsetMs(new Date(guess));
  return Math.max(1, Math.ceil((actual - now.getTime()) / 1000));
}

const minuteIndex = (now: Date) => Math.floor(now.getTime() / MINUTE_MS);

function keyFor(subject: string, policy: RatePolicyName, scope: "minute" | "day", now: Date): string {
  const window = scope === "minute" ? String(minuteIndex(now)) : todayCairo(now);
  return `rl:${subject}:${policy}:${scope}:${window}`;
}

async function consume(db: Db, key: string, expiresAtSec: number): Promise<number> {
  try {
    return await db.bumpCounter(key, expiresAtSec);
  } catch (e) {
    // A counter-store failure must never take the product offline.
    const code = typeof (e as { code?: unknown })?.code === "string" ? ` (${(e as { code: string }).code})` : "";
    console.error(`rate limit counter failed ${e instanceof Error ? e.name : typeof e}${code}`);
    return 0;
  }
}

/**
 * Counts one request against a policy and reports whether it may proceed. Counters are keyed by
 * subject + policy + window in Postgres (`usage_counters`); the minute window is a clock minute and
 * the day window resets at Cairo midnight. A blocked request is still counted.
 */
export async function enforceRateLimit(
  db: Db,
  subject: string,
  policyName: RatePolicyName,
  now: Date = new Date(),
): Promise<RateDecision> {
  const policy = RATE_LIMITS[policyName];
  const nowSec = Math.floor(now.getTime() / 1000);

  const minuteKey = keyFor(subject, policyName, "minute", now);
  if (policy.day === undefined) {
    const minuteCount = await consume(db, minuteKey, nowSec + 120);
    if (minuteCount > policy.minute) {
      return { allowed: false, retryAfterSec: Math.max(1, 60 - (nowSec % 60)), scope: "minute", policy: policyName };
    }
    return { allowed: true };
  }

  const untilMidnight = secondsUntilCairoMidnight(now);
  const dayKey = keyFor(subject, policyName, "day", now);
  const [minuteCount, dayCount] = await Promise.all([
    consume(db, minuteKey, nowSec + 120),
    consume(db, dayKey, nowSec + untilMidnight + 60),
  ]);
  if (minuteCount > policy.minute) {
    return { allowed: false, retryAfterSec: Math.max(1, 60 - (nowSec % 60)), scope: "minute", policy: policyName };
  }
  if (dayCount > policy.day) {
    return { allowed: false, retryAfterSec: untilMidnight, scope: "day", policy: policyName };
  }

  return { allowed: true };
}

/** `Retry-After` value for a 429. */
export function retryAfterHeader(decision: Extract<RateDecision, { allowed: false }>): string {
  return String(decision.retryAfterSec);
}

/** The 429 response: the client waits `Retry-After` seconds before retrying. */
export function rateLimitResponse(decision: Extract<RateDecision, { allowed: false }>): Response {
  return Response.json(
    { error: "rate limit exceeded", scope: decision.scope },
    { status: 429, headers: { "Retry-After": retryAfterHeader(decision) } },
  );
}

/** First hop from `x-forwarded-for`, else `x-real-ip`. Single-user local dev falls back to "local". */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.headers.get("x-real-ip")?.trim() || "local";
}
