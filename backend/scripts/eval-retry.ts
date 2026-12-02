/** Retry for the eval script: transient failures (429, 5xx, network). Unit-tested in tests/eval-retry.test.ts. */
import { ParseError } from "../src/ai/parser";

export type RetryOptions = {
  /** Extra attempts after the first. */
  retries: number;
  /** Backoff before retry n (0-based) is baseMs * 2^n. */
  baseMs: number;
  sleep?: (ms: number) => Promise<void>;
  onRetry?: (err: unknown, attempt: number, waitMs: number) => void;
};

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 429, 5xx and errors without an HTTP status (network). Never ParseError or other 4xx. */
export function isRetryable(err: unknown): boolean {
  if (err instanceof ParseError) return false;
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === "number") return status === 429 || status >= 500;
  return err instanceof Error;
}

export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions): Promise<T> {
  const wait = opts.sleep ?? sleep;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= opts.retries || !isRetryable(err)) throw err;
      const ms = opts.baseMs * 2 ** attempt;
      opts.onRetry?.(err, attempt + 1, ms);
      await wait(ms);
    }
  }
}
