import { API_URL } from "@/lib/api-url";
import { isPublicPath } from "@/lib/public-paths";

/**
 * `fetch` for browser calls to the API. A 401 means the session is gone (revoked, signed out
 * elsewhere): ask the API to drop its cookies and show /login instead of a generic error.
 * Callers still get the response.
 *
 * On a public page a 401 is the normal answer for a signed-out visitor, so it is left alone.
 */
export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  // A trailing slash on the configured origin would produce a double slash in every path.
  const base = API_URL.replace(/\/+$/, "");
  const url = input.startsWith("http") ? input : `${base}${input.startsWith("/") ? input : `/${input}`}`;
  const res = await fetch(url, { ...init, credentials: "include" });
  const onPublicPage = typeof window !== "undefined" && isPublicPath(window.location.pathname);
  if (res.status === 401 && typeof window !== "undefined" && !onPublicPage) {
    void fetch(`${base}/api/auth/signout`, { method: "POST", credentials: "include" });
    window.location.assign("/login");
  }
  return res;
}
