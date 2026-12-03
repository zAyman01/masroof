import { cache } from "react";
import { cookies, headers } from "next/headers";
import { defaultGetToken } from "./backend";
import type { Lang } from "./i18n";
import { loadProfile } from "./profile";
import { isPublicPath } from "./public-paths";

export const LANG_COOKIE = "masroof-lang";

/**
 * Interface language: on public/marketing pages an explicit `masroof-lang` cookie wins so the
 * header toggle works even while signed in; otherwise the signed-in profile's language, else the
 * `masroof-lang` cookie, else Arabic. Signed-out visitors never trigger a backend call.
 * Cached per SSR request across RootLayout, AppLayout, and generateMetadata.
 */
export const resolveLang = cache(async (): Promise<Lang> => {
  const cookieLang = (await cookies()).get(LANG_COOKIE)?.value;
  const explicitCookie: Lang | null = cookieLang === "en" || cookieLang === "ar" ? cookieLang : null;
  const pathname = (await headers()).get("x-pathname");
  if (explicitCookie && pathname && isPublicPath(pathname)) {
    return explicitCookie;
  }
  if (await defaultGetToken()) {
    // Language must never take the page down: if the backend is unreachable, fall back to the cookie
    // and let the page's own data call surface the error.
    const profile = await loadProfile().catch(() => null);
    if (profile) return profile.language;
  }
  return explicitCookie === "en" ? "en" : "ar";
});
