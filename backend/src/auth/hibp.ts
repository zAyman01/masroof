import { createHash } from "node:crypto";

/**
 * Have I Been Pwned breach check via the k-anonymity range API.
 *
 * Only the first five hex characters of the SHA-1 digest leave this server; the full password
 * and the rest of the hash never do. The API answers with a padded list of suffixes.
 *
 * A network/HTTP failure reports `"unavailable"` and the caller decides (we fail open on
 * outage: a breach lookup must not lock people out of sign-up).
 */
export type BreachCheck = "breached" | "clear" | "unavailable";

const HIBP_RANGE_URL = "https://api.pwnedpasswords.com/range/";
const DEFAULT_TIMEOUT_MS = 4_000;

/** The SHA-1 prefix (first 5 hex chars) and suffix (remaining 35) sent to the range API. */
export function hibpRange(password: string): { prefix: string; suffix: string } {
  const digest = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  return { prefix: digest.slice(0, 5), suffix: digest.slice(5) };
}

/** Parses an HIBP range response: `SUFFIX:COUNT` lines, with optional padding. */
export function rangeResponseContainsBreach(body: string, suffix: string): boolean {
  const target = suffix.toUpperCase();
  for (const line of body.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    if (line.slice(0, colon).trim().toUpperCase() !== target) continue;
    const count = Number(line.slice(colon + 1).trim());
    return Number.isFinite(count) && count > 0;
  }
  return false;
}

export async function checkPasswordBreached(
  password: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<BreachCheck> {
  if (!password) return "clear";
  const { prefix, suffix } = hibpRange(password);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  try {
    const response = await fetchImpl(`${HIBP_RANGE_URL}${prefix}`, {
      method: "GET",
      headers: {
        "Add-Padding": "true",
        "User-Agent": "Masroof-Auth",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      console.error(`hibp range check failed: HTTP ${response.status}`);
      return "unavailable";
    }
    const body = await response.text();
    return rangeResponseContainsBreach(body, suffix) ? "breached" : "clear";
  } catch (e) {
    console.error("hibp range check threw:", e instanceof Error ? e.name : typeof e);
    return "unavailable";
  }
}
