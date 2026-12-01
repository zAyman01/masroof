/**
 * `fetch` for browser calls to `/api/*`. A 401 means the session is gone (revoked, signed out
 * elsewhere): sign out and show /login instead of a generic error. Callers still get the response.
 */
export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  if (res.status === 401) window.location.assign("/auth/signout");
  return res;
}
