import { describe, expect, it } from "vitest";
import { ParseError } from "../src/ai/parser";
import { isRetryable, withRetry } from "../scripts/eval-retry";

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
