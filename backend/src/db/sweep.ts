import { pruneAuthTokens } from "../auth/email-tokens";
import type { Db } from "./client";

/**
 * Removes rows that are past their expiry.
 *
 * Several tables are append-only by design and carry an expiry: rate-limit counters, pending
 * drafts, one-time Telegram link tokens, media-group markers and the Telegram update ledger.
 * Nothing used to delete them, so every deployment grew those tables forever.
 *
 * There is no scheduler to run this on: the hosting tier is a free web service that sleeps, and
 * a free service cannot run cron jobs. The sweep is therefore opportunistic - it runs from the
 * request path, at most once per interval, after the response has been sent. The work is small
 * and bounded, and a service that receives no traffic has nothing to clean up.
 */

/** The shortest gap between two sweeps. */
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

let lastSweepAt = 0;

export function shouldSweep(nowMs = Date.now()): boolean {
  return nowMs - lastSweepAt >= SWEEP_INTERVAL_MS;
}

/** How long a Telegram media-group marker is kept. */
const MEDIA_GROUP_TTL_SEC = 60 * 60;
/** How long the Telegram update ledger is kept for replay protection. */
const TELEGRAM_UPDATE_TTL_SEC = 30 * 24 * 60 * 60;

/**
 * Deletes the expired rows. Returns how many were removed, or -1 when the sweep did not run.
 */
export async function sweepExpired(db: Db, nowMs = Date.now()): Promise<number> {
  if (!shouldSweep(nowMs)) return -1;
  // Claim the interval before the work, so a burst of concurrent requests does not start several
  // sweeps at once.
  lastSweepAt = nowMs;
  const nowSec = Math.floor(nowMs / 1000);
  let removed = 0;
  try {
    removed += await db.deleteExpiredCounters(nowSec);
    removed += await pruneAuthTokens(db, nowSec);
    removed += await db.deleteExpiredPendingDrafts(nowSec);
    removed += await db.deleteExpiredTelegramLinkTokens(nowSec);
    removed += await db.deleteOldTelegramMediaGroups(nowSec - MEDIA_GROUP_TTL_SEC);
    removed += await db.deleteOldTelegramUpdates(nowSec - TELEGRAM_UPDATE_TTL_SEC);
  } catch (e) {
    console.error(`expired row sweep failed ${e instanceof Error ? e.name : typeof e}`);
  }
  if (removed > 0) console.log(`swept ${removed} expired rows`);
  return removed;
}

/** Test seam: forget that a sweep just happened. */
export function resetSweep(): void {
  lastSweepAt = 0;
}
