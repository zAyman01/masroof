/**
 * Keeps the confirmation token out of the address bar.
 *
 * The confirmation and recovery material arrives in the query string of the link the user
 * clicks, so the page lands on `/auth/confirm?token_hash=...`. The token is single-use and is
 * only spent when the user presses the button, but until the page hydrates it sits in the
 * address bar, where a screenshot or a shoulder-surfer could read it.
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
