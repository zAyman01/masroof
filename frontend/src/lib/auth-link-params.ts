/**
 * Keeps the confirmation token out of the address bar.
 *
 * Supabase sends the confirmation and recovery material in the query string, so the link the user
 * clicks lands on `/auth/confirm?token_hash=...`. The token is single-use and is only spent when
 * the user presses the button, but until the page hydrates it sits in the address bar, where a
 * screenshot or a shoulder-surfer could read it.
 *
 * A small inline script in the document head stashes the query string in sessionStorage and
 * rewrites the address bar before the first paint. The page reads the parameters from the live
 * URL, falling back to the stash.
 *
 * If sessionStorage is unavailable - a locked-down browser, a private window - the script leaves
 * the URL alone. The token then stays visible, but the flow still works: that is the right way
 * round.
 */

export const AUTH_LINK_STORAGE_KEY = "masroof:auth-link-params";

/** The query parameters the confirmation page understands. */
export const AUTH_LINK_PARAM_NAMES = [
  "token_hash",
  "type",
  "code",
  "flow",
  "next",
  "error",
  "error_code",
] as const;

/**
 * The inline script. It is a constant string: no user content reaches it.
 *
 * It runs before the body is parsed, so `location` is already correct.
 */
export const AUTH_LINK_INIT_SCRIPT = `(function(){try{
if(location.pathname!=="/auth/confirm"&&location.pathname!=="/auth/confirm/")return;
if(!location.search)return;
var keep=new URLSearchParams(location.search);
var stash=new URLSearchParams();
${AUTH_LINK_PARAM_NAMES.map((name) => `if(keep.has("${name}"))stash.set("${name}",keep.get("${name}"));`).join("")}
if(stash.toString()==="")return;
sessionStorage.setItem(${JSON.stringify(AUTH_LINK_STORAGE_KEY)},stash.toString());
history.replaceState(null,"","/auth/confirm");
}catch(e){}})();`;

/** The stashed parameters, or an empty map when there are none. */
export function readStashedAuthLinkParams(): URLSearchParams {
  if (typeof window === "undefined") return new URLSearchParams();
  try {
    const raw = window.sessionStorage.getItem(AUTH_LINK_STORAGE_KEY);
    return raw ? new URLSearchParams(raw) : new URLSearchParams();
  } catch {
    return new URLSearchParams();
  }
}

/** Removes the stash once the page has taken the parameters from it. */
export function clearStashedAuthLinkParams(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(AUTH_LINK_STORAGE_KEY);
  } catch {
    // Nothing to clean up.
  }
}
