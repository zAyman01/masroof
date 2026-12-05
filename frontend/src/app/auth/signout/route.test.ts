import { beforeEach, describe, expect, it, vi } from "vitest";
import { RECOVERY_COOKIE } from "@/lib/auth-recovery";

const signOut = vi.fn<(opts?: { scope?: string }) => Promise<{ error: Error | null }>>(async () => ({ error: null }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { signOut } }) }));

import { GET } from "./route";

const call = () => GET();

beforeEach(() => {
  signOut.mockReset();
  signOut.mockResolvedValue({ error: null });
});

describe("GET /auth/signout", () => {
  it("revokes the session, clears recovery cookie, and lands on /login", async () => {
    const res = await call();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut.mock.calls[0][0]).toBeUndefined();
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
    expect(res.cookies.get(RECOVERY_COOKIE)?.maxAge).toBe(0);
  });

  it("still clears the local session and recovery cookie when revoking fails (network, expired session)", async () => {
    signOut.mockResolvedValueOnce({ error: new Error("network") });
    const res = await call();
    expect(signOut).toHaveBeenLastCalledWith({ scope: "local" });
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
    expect(res.cookies.get(RECOVERY_COOKIE)?.maxAge).toBe(0);
  });
});
