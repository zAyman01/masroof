import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath } from "@/lib/public-paths";
import { SESSION_COOKIE_OPTIONS, supabaseEnv } from "@/lib/supabase/env";

const BACKEND_ORIGIN = process.env.BACKEND_ORIGIN ?? "http://127.0.0.1:3001";

/**
 * Refreshes the Supabase session on every request. Pages need a signed-in user (else /login) except the public ones (marketing, login, offline);
 * /api/* is forwarded to the backend with the session's access token as a Bearer header, and
 * without one the backend answers 401.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const refreshed: { name: string; value: string; options: CookieOptions }[] = [];
  const { url, key } = supabaseEnv();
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

  let response: NextResponse;
  const params = request.nextUrl.searchParams;
  if (pathname === "/" && (params.has("code") || params.has("token_hash"))) {
    // A sign-in link that landed on the Site URL (Supabase's default redirect): finish it there.
    response = NextResponse.redirect(new URL(`/auth/confirm${search}`, request.url));
  } else if (pathname.startsWith("/api/")) {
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
  } else if (!signedIn && !isPublicPath(pathname)) {
    response = NextResponse.redirect(new URL("/login", request.url));
  } else if (signedIn && pathname === "/login") {
    response = NextResponse.redirect(new URL("/dashboard", request.url));
  } else {
    // Pass the refreshed cookies and pathname on so Server Components read the new session and route.
    const headers = new Headers(request.headers);
    headers.set("x-pathname", pathname);
    response = NextResponse.next({ request: { headers } });
  }
  for (const { name, value, options } of refreshed) response.cookies.set(name, value, options);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.[^/]+$).*)"],
};
