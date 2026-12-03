/* Text direction helpers for mixed Arabic and English text. */

/** Arabic, Hebrew, Syriac, Thaana and the Arabic presentation forms: scripts written right to left. */
const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const STRONG_CHAR = /[A-Za-zÀ-ɏ֐-ࣿיִ-﷿ﹰ-﻿]/;

/** Unicode first-strong isolate and pop directional isolate. */
const FSI = "⁨";
const PDI = "⁩";

/**
 * The base direction of a message from its first strong letter, the way `dir="auto"` decides it:
 * an English question in the Arabic interface reads left to right, and the other way round.
 * Digits, punctuation and markdown marks are skipped; text with no letters follows `fallback`.
 */
export function textDir(text: string, fallback: "rtl" | "ltr"): "rtl" | "ltr" {
  const first = STRONG_CHAR.exec(text);
  if (!first) return fallback;
  return RTL_CHAR.test(first[0]) ? "rtl" : "ltr";
}

/**
 * Wraps `value` in Unicode first-strong isolates (FSI … PDI) when its script runs the other way from
 * `context`, so an English name inside an Arabic sentence (or the reverse) keeps its own order and
 * does not drag the numbers and punctuation around it. Same-direction and letterless values are
 * returned as they are.
 */
export function isolate(value: string, context: "rtl" | "ltr"): string {
  if (!STRONG_CHAR.test(value)) return value;
  const own = textDir(value, context);
  const mixed = own !== context || (context === "rtl" ? /[A-Za-z]/.test(value) : RTL_CHAR.test(value));
  return mixed ? `${FSI}${value}${PDI}` : value;
}
