import { beforeEach, describe, expect, it, vi } from "vitest";

vi.spyOn(console, "error").mockImplementation(() => {});

const auth = {
  signInWithOtp: vi.fn<(arg: unknown) => Promise<{ error: (Error & { status?: number; code?: string }) | null }>>(async () => ({ error: null })),
};
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth }) }));
const requestHeaders = new Headers({ origin: "http://localhost:3000" });
vi.mock("next/headers", () => ({ headers: async () => requestHeaders }));

import { sendLoginLink } from "./auth-actions";

beforeEach(() => {
  auth.signInWithOtp.mockClear();
  auth.signInWithOtp.mockResolvedValue({ error: null });
});

describe("sendLoginLink", () => {
  it("asks Supabase for a sign-in link, creating the user if new, landing on /auth/confirm", async () => {
    expect(await sendLoginLink(" mona@example.com ")).toEqual({ ok: true });
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "mona@example.com",
      options: { shouldCreateUser: true, emailRedirectTo: "http://localhost:3000/auth/confirm" },
    });
  });
  it("rejects a malformed email without calling Supabase", async () => {
    expect(await sendLoginLink("not-an-email")).toEqual({ ok: false, reason: "invalid" });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });
  it("reports Supabase's email rate limit as rate_limit", async () => {
    const error = Object.assign(new Error("email rate limit exceeded"), { status: 429, code: "over_email_send_rate_limit" });
    auth.signInWithOtp.mockResolvedValue({ error });
    expect(await sendLoginLink("mona@example.com")).toEqual({ ok: false, reason: "rate_limit" });
  });
  it("reports any other Supabase error as failed", async () => {
    auth.signInWithOtp.mockResolvedValue({ error: Object.assign(new Error("boom"), { status: 500 }) });
    expect(await sendLoginLink("mona@example.com")).toEqual({ ok: false, reason: "failed" });
  });
});
