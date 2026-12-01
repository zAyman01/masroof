import { formatMoney } from "@masroof/domain/money";

/** Tool results keyed by tool-call id: `{ t1: {...}, t2: {...} }`. */
export type ToolResults = Record<string, Record<string, unknown>>;

export type Locale = "ar" | "en";

/**
 * Fields (matched on the LAST path segment) that hold integer piasters and
 * render through `formatMoney`. Every other numeric field renders as a plain
 * number. Tools must name scalar fields accordingly; nested objects are fine
 * (`a.total`), array indices are not (the regex has no digits).
 */
export const MONEY_FIELDS: ReadonlySet<string> = new Set([
  "available",
  "income",
  "fixed",
  "goal",
  "variable",
  "safePerDay",
  "availableAfter",
  "newSafePerDay",
  "shortfall",
  "required",
  "meanSurplus",
  "freeNeeded",
  "impact",
  "amount",
  "total",
]);

const PLACEHOLDER_RE = /\{\{(t\d+)\.([a-zA-Z_.]+)\}\}/g;
/** Any Unicode decimal digit: Latin, Arabic-Indic, Persian, full-width, etc. */
const DIGIT_RE = /\p{Nd}/u;
const STRAY_BRACE_RE = /\{\{|\}\}/;
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

type Resolved = { ok: true; value: number; money: boolean } | { ok: false; error: string };

function resolve(id: string, path: string, results: ToolResults): Resolved {
  const ref = `{{${id}.${path}}}`;
  if (!Object.hasOwn(results, id)) return { ok: false, error: `Unknown tool result "${id}" in ${ref}` };
  let cur: unknown = results[id];
  for (const seg of path.split(".")) {
    if (cur === null || typeof cur !== "object" || Array.isArray(cur) || !Object.hasOwn(cur, seg)) {
      return { ok: false, error: `Path does not exist: ${ref}` };
    }
    cur = (cur as Record<string, unknown>)[seg];
  }
  if (typeof cur !== "number" || !Number.isFinite(cur)) {
    return { ok: false, error: `Placeholder is not a number: ${ref}` };
  }
  const last = path.split(".").at(-1) as string;
  const money = MONEY_FIELDS.has(last);
  if (money && !Number.isInteger(cur)) {
    return { ok: false, error: `Money field is not an integer number of piasters: ${ref}` };
  }
  return { ok: true, value: cur, money };
}

/**
 * Text may contain no digits outside valid placeholders, and every placeholder
 * must resolve to a finite number (integer for money fields).
 */
export function validateAnswer(text: string, results: ToolResults): { ok: true } | { ok: false; error: string } {
  for (const m of text.matchAll(PLACEHOLDER_RE)) {
    const r = resolve(m[1] as string, m[2] as string, results);
    if (!r.ok) return r;
  }
  const rest = text.replace(PLACEHOLDER_RE, "");
  if (DIGIT_RE.test(rest)) {
    return { ok: false, error: "Text contains digits outside {{tN.path}} placeholders. Write every number as a placeholder." };
  }
  if (STRAY_BRACE_RE.test(rest)) {
    return { ok: false, error: "Text contains a malformed placeholder. Use exactly {{tN.path}}." };
  }
  return { ok: true };
}

function formatPlain(n: number, locale: Locale): string {
  const text = String(Number(n.toFixed(1)));
  if (locale === "en") return text;
  return text.replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)] as string).replace(/\./g, "٫");
}

/** Fills placeholders. Throws if one does not resolve: call `validateAnswer` first. */
export function renderAnswer(text: string, results: ToolResults, locale: Locale): string {
  return text.replace(PLACEHOLDER_RE, (_match, id: string, path: string) => {
    const r = resolve(id, path, results);
    if (!r.ok) throw new Error(r.error);
    return r.money ? formatMoney(r.value, locale) : formatPlain(r.value, locale);
  });
}
