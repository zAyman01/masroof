import { describe, expect, it } from "vitest";
import { ParseError } from "../src/ai/parser";
import { isRetryable, retryDelayMs, withRetry } from "../scripts/eval-retry";

function apiError(status: number, message = "{}"): Error & { status: number } {
  return Object.assign(new Error(message), { name: "ApiError", status });
}

describe("isRetryable", () => {
  it("retries 429, 5xx and network errors, not ParseError or 4xx", async () => {
    expect(isRetryable(apiError(429))).toBe(true);
    expect(isRetryable(apiError(503))).toBe(true);
    expect(isRetryable(apiError(500))).toBe(true);
    expect(isRetryable(new TypeError("fetch failed"))).toBe(true);
    expect(isRetryable(new ParseError("bad"))).toBe(false);
    expect(isRetryable(apiError(400))).toBe(false);
    expect(isRetryable(apiError(404))).toBe(false);
  });
});

describe("retryDelayMs", () => {
  it("reads the server retryDelay when present", async () => {
    const msg = '{"error":{"code":429,"details":[{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"23s"}]}}';
    expect(retryDelayMs(apiError(429, msg), 1000)).toBe(23_000);
    expect(retryDelayMs(apiError(429, '{"retryDelay":"1.5s"}'), 1000)).toBe(1500);
  });
  it("falls back to the given backoff", async () => {
    expect(retryDelayMs(apiError(503), 4000)).toBe(4000);
  });
});

describe("withRetry", () => {
  it("retries up to 3 times with exponential backoff, then succeeds", async () => {
    const waits: number[] = [];
    let calls = 0;
    const out = await withRetry(
      async () => {
        calls++;
        if (calls < 4) throw apiError(503);
        return "ok";
      },
      { retries: 3, baseMs: 1000, sleep: async (ms) => void waits.push(ms) },
    );
    expect(out).toBe("ok");
    expect(waits).toEqual([1000, 2000, 4000]);
  });
  it("gives up after the retries and rethrows", async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw apiError(429);
        },
        { retries: 3, baseMs: 1, sleep: async () => {} },
      ),
    ).rejects.toMatchObject({ status: 429 });
    expect(calls).toBe(4);
  });
  it("gives up at once when the server asks to wait longer than maxWaitMs (daily quota)", async () => {
    let calls = 0;
    const waits: number[] = [];
    await expect(
      withRetry(
        async () => {
          calls++;
          throw apiError(429, '{"retryDelay":"76295s"}');
        },
        { retries: 3, baseMs: 1, maxWaitMs: 120_000, sleep: async (ms) => void waits.push(ms) },
      ),
    ).rejects.toMatchObject({ status: 429 });
    expect(calls).toBe(1);
    expect(waits).toEqual([]);
  });
  it("does not retry a ParseError", async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw new ParseError("bad");
        },
        { retries: 3, baseMs: 1, sleep: async () => {} },
      ),
    ).rejects.toBeInstanceOf(ParseError);
    expect(calls).toBe(1);
  });
});
