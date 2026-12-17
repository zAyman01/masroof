import type { AuthTokenPurpose, AuthTokenRow, Db } from "../db/types";
import { hashToken, newId, newOpaqueToken } from "./tokens";

/**
 * Single-use emailed link tokens.
 *
 *  - Only the SHA-256 hash is stored; the raw token exists only in the email link.
 *  - Verification links live 24 h; password-reset links live 30 min.
 *  - Sending a fresh link voids every earlier unused link for that account and purpose.
 *  - At most 5 sends per account per purpose in any rolling 24 h window (counted from token
 *    rows, so superseded/consumed tokens still count toward the cap).
 */
export const EMAIL_TOKEN_TTL_SEC: Record<AuthTokenPurpose, number> = {
  verify_email: 24 * 60 * 60,
  reset_password: 30 * 60,
};

export const EMAIL_SEND_LIMIT = 5;
export const EMAIL_SEND_WINDOW_SEC = 24 * 60 * 60;

export type IssueEmailTokenResult =
  | { ok: true; token: string; expiresAt: number }
  | { ok: false; reason: "rate_limit"; retryAfterSec: number };

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

export async function issueEmailToken(
  db: Db,
  input: { authAccountId: string; purpose: AuthTokenPurpose; nowSec?: number },
): Promise<IssueEmailTokenResult> {
  const now = input.nowSec ?? nowSeconds();
  const sentAt = await db.listAuthTokenCreatedAt(
    input.authAccountId,
    input.purpose,
    now - EMAIL_SEND_WINDOW_SEC,
  );
  if (sentAt.length >= EMAIL_SEND_LIMIT) {
    const oldest = Math.min(...sentAt);
    const retryAfterSec = Math.max(1, oldest + EMAIL_SEND_WINDOW_SEC - now);
    return { ok: false, reason: "rate_limit", retryAfterSec };
  }

  // The new link replaces every earlier unused one for this account and purpose.
  await db.voidAuthTokens(input.authAccountId, input.purpose, now);

  const token = newOpaqueToken();
  const expiresAt = now + EMAIL_TOKEN_TTL_SEC[input.purpose];
  await db.insertAuthToken({
    id: newId(),
    authAccountId: input.authAccountId,
    purpose: input.purpose,
    tokenHash: hashToken(token),
    expiresAt,
    createdAt: now,
  });
  return { ok: true, token, expiresAt };
}

/**
 * Consumes a raw emailed token exactly once. Returns the token row when valid; null for an
 * unknown, wrong-purpose, expired, or already-used token. The consume is a conditional update,
 * so two concurrent requests cannot both redeem the same link.
 */
export async function consumeEmailToken(
  db: Db,
  input: { token: string; purpose: AuthTokenPurpose; nowSec?: number },
): Promise<AuthTokenRow | null> {
  const raw = input.token.trim();
  if (!raw) return null;
  const now = input.nowSec ?? nowSeconds();
  const row = await db.findAuthTokenByHash(hashToken(raw));
  if (!row || row.purpose !== input.purpose || row.usedAt !== null || row.expiresAt <= now) {
    return null;
  }
  const consumed = await db.consumeAuthToken(row.id, now);
  return consumed ? row : null;
}

/** Housekeeping for old auth token rows; keeps the send-cap window counted. */
export async function pruneAuthTokens(db: Db, nowSec = nowSeconds()): Promise<number> {
  return db.deleteAuthTokensCreatedBefore(nowSec - EMAIL_SEND_WINDOW_SEC);
}
