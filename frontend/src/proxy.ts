import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isRecoveryAllowedPath, parseRecoveryCookie, RECOVERY_COOKIE, recoveryCookieOptions } from "@/lib/auth-recovery";
import { isAuthEntryPath, isPublicPath } from "@/lib/public-paths";
import { appOrigin, SESSION_COOKIE_OPTIONS, supabaseEnv } from "@/lib/supabase/env";

const BACKEND_ORIGIN = process.env.BACKEND_ORIGIN ?? "http://127.0.0.1:3001";

/**
 * Refreshes the Supabase session on every request. Pages need a signed-in user (else /login)
 * except the public ones (marketing, auth entry, offline). Active password recovery sessions
 * are isolated to /reset-password and blocked from /api/* until password update completes.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const refreshed: { name: string; value: string; options: CookieOptions }[] = [];
  const { url, key } = supabaseEnv();
  const origin = appOrigin();
  const supabase = createServerClient(url, key, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const c of cookiesToSet) {
          request.cookies.set(c.name, c.value);
          refreshed.push(c);
        }
      },
    },
  });
  // Verifies the access token locally against the project's JWKS (no Auth server round trip)
  // and refreshes it when expired.
  const { data: claims } = await supabase.auth.getClaims();
  const signedIn = Boolean(claims?.claims);
  const recoveryState = parseRecoveryCookie(request.cookies.get(RECOVERY_COOKIE)?.value);

  let response: NextResponse;
  const params = request.nextUrl.searchParams;
  if (pathname === "/" && (params.has("code") || params.has("token_hash") || params.has("error_code"))) {
    // An auth email link that landed on the Site URL: finish confirmation there.
    response = NextResponse.redirect(new URL(`/auth/confirm${search}`, origin));
  } else if (pathname.startsWith("/api/")) {
    if (signedIn && recoveryState !== "none") {
      response = NextResponse.json({ error: "password reset required" }, { status: 403 });
    } else {
      const headers = new Headers(request.headers);
      // The backend reads identity only from the Bearer token; session cookies (incl. the refresh
      // token) and any browser-sent Authorization stay here.
      headers.delete("authorization");
      headers.delete("cookie");
      if (signedIn) {
        const { data } = await supabase.auth.getSession();
        if (data.session) headers.set("authorization", `Bearer ${data.session.access_token}`);
      }
      response = NextResponse.rewrite(new URL(pathname + search, BACKEND_ORIGIN), { request: { headers } });
    }
  } else if (signedIn && recoveryState === "expired") {
    if (pathname === "/auth/signout") {
      const headers = new Headers(request.headers);
      headers.set("x-pathname", pathname);
      response = NextResponse.next({ request: { headers } });
    } else {
      response = NextResponse.redirect(new URL("/auth/signout", origin));
    }
  } else if (signedIn && recoveryState === "active") {
    if (!isRecoveryAllowedPath(pathname)) {
      response = NextResponse.redirect(new URL("/reset-password", origin));
    } else {
      const headers = new Headers(request.headers);
      headers.set("x-pathname", pathname);
      response = NextResponse.next({ request: { headers } });
    }
  } else if (!signedIn && pathname === "/reset-password") {
    response = NextResponse.redirect(new URL("/forgot-password?expired=1", origin));
  } else if (!signedIn && !isPublicPath(pathname)) {
    response = NextResponse.redirect(new URL("/login", origin));
  } else if (signedIn && recoveryState === "none" && isAuthEntryPath(pathname)) {
    response = NextResponse.redirect(new URL("/dashboard", origin));
  } else {
    // Pass the refreshed cookies and pathname on so Server Components read the new session and route.
    const headers = new Headers(request.headers);
    headers.set("x-pathname", pathname);
    response = NextResponse.next({ request: { headers } });
  }
  for (const { name, value, options } of refreshed) response.cookies.set(name, value, options);
  if (!signedIn && recoveryState !== "none") {
    response.cookies.set(RECOVERY_COOKIE, "", recoveryCookieOptions(true));
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.[^/]+$).*)"],
};
