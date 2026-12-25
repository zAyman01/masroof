import { API_URL } from "@/lib/api-url";
import { isPublicPath } from "@/lib/public-paths";

const REFRESH_PATH = "/api/auth/refresh";

async function postRefresh(base: string): Promise<Response> {
  return fetch(`${base}${REFRESH_PATH}`, { method: "POST", credentials: "include" });
}

/**
 * `fetch` for browser calls to the API. A 401 may mean the access token expired while Render was
 * asleep: try one explicit refresh, then retry the original call. Only a confirmed invalid session
 * sends the user to /login.
 */
export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  // A trailing slash on the configured origin would produce a double slash in every path.
  const base = API_URL.replace(/\/+$/, "");
  const url = input.startsWith("http") ? input : `${base}${input.startsWith("/") ? input : `/${input}`}`;
  const isRefresh = url.startsWith(`${base}${REFRESH_PATH}`);
  const res = await fetch(url, { ...init, credentials: "include" });
  const onPublicPage = typeof window !== "undefined" && isPublicPath(window.location.pathname);
  if (res.status !== 401 || typeof window === "undefined" || onPublicPage || isRefresh) return res;

  let refresh: Response;
  try {
    refresh = await postRefresh(base);
  } catch {
    return res;
  }
  if (refresh.ok) {
    return fetch(url, { ...init, credentials: "include" });
  }
  if (refresh.status === 401) {
    window.location.assign("/login");
  }
  return res;
}
