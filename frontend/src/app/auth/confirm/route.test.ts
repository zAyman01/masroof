import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const verifyOtp = vi.fn<(arg: unknown) => Promise<{ error: Error | null }>>(async () => ({ error: null }));
const exchangeCodeForSession = vi.fn<(arg: string) => Promise<{ error: Error | null }>>(async () => ({ error: null }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { verifyOtp, exchangeCodeForSession } }),
}));

import { GET } from "./route";

const call = (query: string) => GET(new NextRequest(`http://localhost:3000/auth/confirm${query}`));

beforeEach(() => {
  verifyOtp.mockReset().mockResolvedValue({ error: null });
  exchangeCodeForSession.mockReset().mockResolvedValue({ error: null });
});

describe("GET /auth/confirm", () => {
  it("verifies a token_hash link and opens the app", async () => {
    const res = await call("?token_hash=abc&type=email");
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: "abc", type: "email" });
    expect(res.headers.get("location")).toBe("http://localhost:3000/dashboard");
  });

  it("exchanges a PKCE code and opens the app", async () => {
    const res = await call("?code=xyz");
    expect(exchangeCodeForSession).toHaveBeenCalledWith("xyz");
    expect(res.headers.get("location")).toBe("http://localhost:3000/dashboard");
  });

  it("sends a rejected or expired link back to /login", async () => {
    verifyOtp.mockResolvedValueOnce({ error: new Error("expired") });
    expect((await call("?token_hash=abc&type=email")).headers.get("location")).toBe("http://localhost:3000/login?link=failed");
  });

  it("ignores unknown types and empty links", async () => {
    expect((await call("?token_hash=abc&type=nope")).headers.get("location")).toBe("http://localhost:3000/login?link=failed");
    expect((await call("")).headers.get("location")).toBe("http://localhost:3000/login?link=failed");
    expect(verifyOtp).not.toHaveBeenCalled();
  });
});
