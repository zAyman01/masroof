import { NextResponse, type NextRequest } from "next/server";
import { RECOVERY_COOKIE } from "@/lib/auth-recovery";
import { backendFetch, defaultGetToken } from "@/lib/backend";
import { LANG_COOKIE } from "@/lib/lang";
import { safeNext } from "@/lib/safe-next";

const YEAR = 60 * 60 * 24 * 365;

/** GET /lang?to=ar|en[&next=/path]: remembers the language cookie (and syncs the signed-in profile if one exists and recovery is not pending), then redirects. */
export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const to = url.searchParams.get("to") === "en" ? "en" : "ar";
  const recoveryPending = Boolean(req.cookies.get(RECOVERY_COOKIE)?.value);
  if (!recoveryPending && (await defaultGetToken())) {
    await backendFetch("/api/settings/language", {
      method: "PATCH",
      body: JSON.stringify({ language: to }),
    }).catch(() => null);
  }
  const referer = req.headers.get("referer");
  let back: string | null = null;
  try {
    if (referer && new URL(referer).origin === url.origin) back = new URL(referer).pathname;
  } catch {}
  const res = NextResponse.redirect(new URL(safeNext(url.searchParams.get("next") ?? back), url));
  res.cookies.set(LANG_COOKIE, to, { path: "/", maxAge: YEAR, sameSite: "lax" });
  return res;
}
