import { cookies } from "next/headers";
import { defaultGetToken } from "./backend";
import type { Lang } from "./i18n";
import { loadProfile } from "./profile";

export const LANG_COOKIE = "masroof-lang";

/**
 * Interface language: the signed-in profile's language, else the `masroof-lang` cookie (set by the
 * marketing language toggle), else Arabic. Signed-out visitors never trigger a backend call.
 */
export async function resolveLang(): Promise<Lang> {
  if (await defaultGetToken()) {
    // Language must never take the page down: if the backend is unreachable, fall back to the cookie
    // and let the page's own data call surface the error.
    const profile = await loadProfile().catch(() => null);
    if (profile) return profile.language;
  }
  return (await cookies()).get(LANG_COOKIE)?.value === "en" ? "en" : "ar";
}
