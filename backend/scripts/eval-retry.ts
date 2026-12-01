/** Retry for the eval scripts: transient Gemini failures (429, 5xx, network). Unit-tested in tests/eval-retry.test.ts. */
import { ParseError } from "../src/ai/parser";

export type RetryOptions = {
  /** Extra attempts after the first. */
  retries: number;
  /** Backoff before retry n (0-based) is baseMs * 2^n, unless the server sends a retryDelay. */
  baseMs: number;
  /** A wait longer than this (e.g. a server retryDelay for a daily quota) gives up instead. Default 120 s. */
  maxWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onRetry?: (err: unknown, attempt: number, waitMs: number) => void;
};

const DEFAULT_MAX_WAIT_MS = 120_000;
const RETRY_DELAY = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/;

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 429, 5xx and errors without an HTTP status (network). Never ParseError or other 4xx. */
export function isRetryable(err: unknown): boolean {
  if (err instanceof ParseError) return false;
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === "number") return status === 429 || status >= 500;
  return err instanceof Error;
}

/** The server's `retryDelay` (e.g. "23s") from the error message, else `fallbackMs`. */
export function retryDelayMs(err: unknown, fallbackMs: number): number {
  const m = err instanceof Error ? RETRY_DELAY.exec(err.message) : null;
  return m ? Math.ceil(Number(m[1]) * 1000) : fallbackMs;
}

export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions): Promise<T> {
  const wait = opts.sleep ?? sleep;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= opts.retries || !isRetryable(err)) throw err;
      const ms = retryDelayMs(err, opts.baseMs * 2 ** attempt);
      if (ms > (opts.maxWaitMs ?? DEFAULT_MAX_WAIT_MS)) throw err;
      opts.onRetry?.(err, attempt + 1, ms);
      await wait(ms);
    }
  }
}
