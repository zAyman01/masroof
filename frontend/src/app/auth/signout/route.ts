import { NextResponse } from "next/server";
import { RECOVERY_COOKIE, recoveryCookieOptions } from "@/lib/auth-recovery";
import { appOrigin } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Signs out, then shows /login. Used by the sign-out button and by backendFetch on a backend 401
 * (redirecting straight to /login would loop while the proxy still sees a Supabase session).
 * Revokes the session at Supabase; if that fails (network, already-invalid session), clears the
 * local cookies anyway so the user is never left signed in. Always clears recovery state.
 */
export async function GET() {
  const supabase = await createSupabaseServerClient();
  let revoked = false;
  try {
    revoked = !(await supabase.auth.signOut()).error;
  } catch {}
  if (!revoked) await supabase.auth.signOut({ scope: "local" });
  const res = NextResponse.redirect(new URL("/login", appOrigin()));
  res.cookies.set(RECOVERY_COOKIE, "", recoveryCookieOptions(true));
  return res;
}
