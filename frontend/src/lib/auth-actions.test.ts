import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = {
  signInWithOtp: vi.fn(async (_: unknown) => ({ error: null as Error | null })),
  verifyOtp: vi.fn(async (_: unknown) => ({ error: null as Error | null })),
};
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth }) }));

import { sendLoginCode, verifyLoginCode } from "./auth-actions";

beforeEach(() => {
  auth.signInWithOtp.mockClear();
  auth.verifyOtp.mockClear();
  auth.signInWithOtp.mockResolvedValue({ error: null });
  auth.verifyOtp.mockResolvedValue({ error: null });
});

describe("sendLoginCode", () => {
  it("asks Supabase for an email code, creating the user if new", async () => {
    expect(await sendLoginCode(" mona@example.com ")).toEqual({ ok: true });
    expect(auth.signInWithOtp).toHaveBeenCalledWith({ email: "mona@example.com", options: { shouldCreateUser: true } });
  });
  it("rejects a malformed email without calling Supabase", async () => {
    expect(await sendLoginCode("not-an-email")).toEqual({ ok: false });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });
  it("reports a Supabase error as not ok", async () => {
    auth.signInWithOtp.mockResolvedValue({ error: new Error("rate limited") });
    expect(await sendLoginCode("mona@example.com")).toEqual({ ok: false });
  });
});

describe("verifyLoginCode", () => {
  it("verifies a 6-digit code, accepting Arabic digits", async () => {
    expect(await verifyLoginCode("mona@example.com", "١٢٣ ٤٥٦")).toEqual({ ok: true });
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: "mona@example.com", token: "123456", type: "email" });
  });
  it("rejects a code that is not 6 digits without calling Supabase", async () => {
    expect(await verifyLoginCode("mona@example.com", "12345")).toEqual({ ok: false });
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });
  it("reports a wrong code as not ok", async () => {
    auth.verifyOtp.mockResolvedValue({ error: new Error("invalid") });
    expect(await verifyLoginCode("mona@example.com", "123456")).toEqual({ ok: false });
  });
});
