import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const OTP_TYPES = new Set<EmailOtpType>(["email", "magiclink", "signup", "invite", "recovery", "email_change"]);

/**
 * Where the sign-in email's link lands. Handles both shapes Supabase can send: `token_hash` + `type`
 * (a template linking here directly; works on any device) and `code` (the default link, PKCE: only
 * in the browser that asked for the email). Success sets the session cookies and opens the app;
 * anything else goes back to /login with `?link=failed` so the page can say so.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;
  const code = params.get("code");
  const supabase = await createSupabaseServerClient();

  let ok = false;
  try {
    if (tokenHash && type && OTP_TYPES.has(type)) {
      ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;
    } else if (code) {
      ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
    }
  } catch {
    ok = false;
  }
  return NextResponse.redirect(new URL(ok ? "/dashboard" : "/login?link=failed", request.url));
}
