/**
 * Token accounting for the AI surface.
 *
 * The request rate limits say how often a user may ask a question; they say nothing about how
 * much a turn costs. A month of heavy use is what actually costs money, so the tokens are
 * counted and capped.
 *
 * The count is an estimate from the text sent and received. It over-counts rather than
 * under-counts, because a ceiling that is slightly too low costs the user a turn and a ceiling
 * that is slightly too high costs money.
 */

/** Characters per token. Three is conservative for both English and Arabic. */
const CHARS_PER_TOKEN = 3;

/** Tokens per counted unit: the counters store units, not individual tokens. */
export const TOKENS_PER_UNIT = 1_000;

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/** The units to count for a number of tokens. */
export function unitsFor(tokens: number): number {
  return Math.max(1, Math.ceil(tokens / TOKENS_PER_UNIT));
}

/** The counter key for a user's tokens in a month. */
export function userTokenKey(userId: number, month: string): string {
  return `ai:user:${userId}:${month}`;
}

/** The counter key for every user's tokens in a month. */
export function globalTokenKey(month: string): string {
  return `ai:global:${month}`;
}

/**
 * The monthly ceiling for one user, in units of a thousand tokens.
 *
 * Generous on purpose: a heavy user should not be cut off mid-conversation. The point is that
 * one account cannot run up a bill that grows without bound.
 */
export const USER_TOKEN_CEILING_UNITS = 500;

/**
 * The monthly ceiling for every user together.
 *
 * The circuit breaker. When it trips, the assistant stops for everyone rather than the bill
 * growing past what the product can carry.
 */
export const GLOBAL_TOKEN_CEILING_UNITS = 5_000;

/** When the monthly counter expires: the first second of the next month. */
export function monthEndSec(month: string): number {
  const [year, monthNumber] = month.split("-").map(Number);
  return Math.ceil(Date.UTC(year, monthNumber, 1) / 1000);
}
