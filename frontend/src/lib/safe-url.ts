/**
 * Scheme allow-list for URLs that come from the API.
 *
 * The API hands the browser URLs for receipt evidence (signed storage links) and for the Telegram
 * bot. Rendering one into `href` without checking its scheme means a `javascript:` URL returned
 * by the API would run on click. The API is trusted, but a URL is data: it should be validated
 * where it becomes an attribute, not where it was produced.
 */

/** Schemes that may appear in a link the user can follow. */
const LINK_PROTOCOLS = new Set(["http:", "https:"]);

/** Schemes that may appear as an image source. */
const IMAGE_PROTOCOLS = new Set(["http:", "https:", "blob:", "data:"]);

/**
 * Returns the URL when it is safe to use, and `undefined` otherwise.
 *
 * A site-relative path (`/ledger`) cannot carry a scheme and is always safe. An absolute URL
 * must use an allowed scheme. Anything else - `javascript:`, `data:text/html`, `vbscript:` - is
 * dropped, and the caller renders nothing.
 */
export function safeUrl(
  value: string | null | undefined,
  options: { image?: boolean } = {},
): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;

  // A path cannot carry a scheme. "//host" is protocol-relative and therefore not a path.
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;

  const allowed = options.image ? IMAGE_PROTOCOLS : LINK_PROTOCOLS;
  try {
    const parsed = new URL(trimmed);
    return allowed.has(parsed.protocol) ? trimmed : undefined;
  } catch {
    return undefined;
  }
}

/** The same check for a URL that will be opened in a new window. */
export function safeWindowUrl(value: string | null | undefined): string | undefined {
  return safeUrl(value);
}
