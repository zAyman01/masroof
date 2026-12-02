import { beforeEach, describe, expect, it, vi } from "vitest";

vi.spyOn(console, "error").mockImplementation(() => {});

const auth = {
  signInWithPassword: vi.fn<(arg: unknown) => Promise<{ error: (Error & { status?: number; code?: string }) | null }>>(async () => ({ error: null })),
};
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth }) }));

import { signInWithPassword } from "./auth-actions";

beforeEach(() => {
  auth.signInWithPassword.mockClear();
  auth.signInWithPassword.mockResolvedValue({ error: null });
});

describe("signInWithPassword", () => {
  it("signs in with trimmed email and password via Supabase", async () => {
    expect(await signInWithPassword(" mona@example.com ", "123456789")).toEqual({ ok: true });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: "mona@example.com",
      password: "123456789",
    });
  });

  it("rejects a malformed email without calling Supabase", async () => {
    expect(await signInWithPassword("not-an-email", "123456789")).toEqual({ ok: false, reason: "invalid_email" });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("rejects an empty password without calling Supabase", async () => {
    expect(await signInWithPassword("mona@example.com", "")).toEqual({ ok: false, reason: "invalid_password" });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "invalid credentials",
      error: Object.assign(new Error("Invalid login credentials"), { status: 400, code: "invalid_credentials" }),
      expected: "invalid_credentials",
    },
    {
      name: "rate limit",
      error: Object.assign(new Error("rate limit exceeded"), { status: 429, code: "over_request_rate_limit" }),
      expected: "rate_limit",
    },
    {
      name: "any other Supabase error",
      error: Object.assign(new Error("boom"), { status: 500 }),
      expected: "failed",
    },
  ])("maps $name to $expected", async ({ error, expected }) => {
    auth.signInWithPassword.mockResolvedValue({ error });
    expect(await signInWithPassword("mona@example.com", "123456789")).toEqual({ ok: false, reason: expected });
  });
});
