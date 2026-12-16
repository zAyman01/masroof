import { API_URL } from "@/lib/api-url";

/**
 * `fetch` for browser calls to the API. A 401 means the session is gone (revoked, signed out
 * elsewhere): ask the API to drop its cookies and show /login instead of a generic error.
 * Callers still get the response.
 */
export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const url = input.startsWith("http") ? input : `${API_URL}${input}`;
  const res = await fetch(url, { ...init, credentials: "include" });
  if (res.status === 401 && typeof window !== "undefined") {
    void fetch(`${API_URL}/api/auth/signout`, { method: "POST", credentials: "include" });
    window.location.assign("/login");
  }
  return res;
}
