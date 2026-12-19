import { CONFIG } from "@masroof/domain/config";
import { toPiasters } from "@masroof/domain/money";
import { normalizeDigits, normalizeMerchant } from "@masroof/domain/text";
import type { Piasters } from "@masroof/domain/types";
import { categorize } from "./categorizer";

/** One entry as returned by Gemini, before any validation. */
export type RawEntry = {
  amount: string;
  type: "income" | "expense";
  merchant: string;
  note: string;
  category_guess: string;
  date: string;
  confidence: number;
};

export type Flag = "amount_invalid" | "date_out_of_range" | "possible_duplicate" | "low_confidence";

/** A validated entry for the confirm card. */
export type Draft = {
  draftId: string;
  amount: Piasters;
  type: "income" | "expense";
  categoryKey: string;
  merchantNorm: string;
  note: string;
  date: string;
  confidence: number;
  flags: Flag[];
};

/**
 * A recently saved transaction, used for the duplicate check. `Txn` has no created time,
 * so the caller (the API route) maps its saved rows to this shape.
 */
export type RecentTxn = { amount: Piasters; categoryKey: string; createdAtMs: number };

export type PostProcessContext = {
  /** Today, `YYYY-MM-DD`, Africa/Cairo. */
  today: string;
  /** merchantNorm -> category key (user corrections). */
  memory: Record<string, string>;
  recent: RecentTxn[];
  nowMs: number;
  /** The profile's own categories, so the model's guess can name one. Archived ones are excluded. */
  customCategories?: { key: string; name: string; kind: "expense" | "income" }[];
  /** Draft id factory. Default is deterministic: `d${index}`. */
  idFactory?: (index: number) => string;
};

const NOTE_MAX = 200;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_RANGE_DAYS = 60;
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const CURRENCY_WORD = /(?:جنيهات|جنيهًا|جنيهاً|جنيها|جنيه|جنية|ج\s?\.?\s?م\.?|egp|pounds?|l\.?e\.?)/i;
const TRAILING_CURRENCY = new RegExp(`\\s*${CURRENCY_WORD.source}\\s*$`, "i");
const LEADING_CURRENCY = new RegExp(`^\\s*${CURRENCY_WORD.source}\\s*`, "i");

/** `YYYY-MM-DD` -> UTC day number, or undefined if not a real calendar date. */
function dayNumber(date: string): number | undefined {
  const m = DATE_RE.exec(date);
  if (!m) return undefined;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const back = new Date(ms).toISOString().slice(0, 10);
  return back === date ? ms / DAY_MS : undefined;
}

/** Amount in piasters, or 0 when the text is not a positive amount. Never throws. */
function parseAmount(rawAmount: unknown): Piasters {
  if (typeof rawAmount !== "string" && typeof rawAmount !== "number") return 0;
  const text = String(rawAmount).trim().replace(TRAILING_CURRENCY, "").replace(LEADING_CURRENCY, "");
  try {
    const p = toPiasters(text);
    return p > 0 ? p : 0;
  } catch {
    return 0;
  }
}

function truncateNote(note: unknown): string {
  if (typeof note !== "string") return "";
  let out = note.trim().slice(0, NOTE_MAX);
  // Do not leave half of a surrogate pair at the cut.
  const last = out.charCodeAt(out.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1);
  return out;
}

/**
 * Turn Gemini's raw entries into validated drafts. Never throws: bad input becomes flags.
 *
 * - amount: Arabic digits, separators and a trailing currency word are handled; anything
 *   not a positive amount becomes 0 with `amount_invalid`.
 * - date: invalid or empty becomes `ctx.today`; outside [today-60d, today] is kept and flagged.
 * - type: anything but `income` becomes `expense`.
 * - category: see `categorize`; always valid for the entry's type.
 * - duplicate: a `ctx.recent` item with the same amount and category, created within
 *   `CONFIG.duplicateWindowMin` minutes of `ctx.nowMs`.
 * - draftId: `d${index}` unless `ctx.idFactory` is given.
 */
export function postProcess(raw: RawEntry[], ctx: PostProcessContext): Draft[] {
  const todayDay = dayNumber(ctx.today);
  const windowMs = CONFIG.duplicateWindowMin * MINUTE_MS;

  return raw.map((entry, i) => {
    const flags: Flag[] = [];

    const amount = parseAmount(entry.amount);
    if (amount <= 0) flags.push("amount_invalid");

    const rawDate = typeof entry.date === "string" ? normalizeDigits(entry.date.trim()) : "";
    const entryDay = dayNumber(rawDate);
    const date = entryDay === undefined ? ctx.today : rawDate;
    if (entryDay !== undefined && todayDay !== undefined && (entryDay > todayDay || entryDay < todayDay - DATE_RANGE_DAYS)) {
      flags.push("date_out_of_range");
    }

    const type = entry.type === "income" ? "income" : "expense";
    const merchantNorm = normalizeMerchant(typeof entry.merchant === "string" ? entry.merchant : "");
    const note = truncateNote(entry.note);
    const guess = typeof entry.category_guess === "string" ? entry.category_guess : "";
    const extraKeys = (ctx.customCategories ?? []).filter((c) => c.kind === type).map((c) => c.key);
    const categoryKey = categorize(merchantNorm, note, guess, ctx.memory, type, extraKeys);

    if (
      amount > 0 &&
      ctx.recent.some(
        (r) => r.amount === amount && r.categoryKey === categoryKey && Math.abs(ctx.nowMs - r.createdAtMs) <= windowMs,
      )
    ) {
      flags.push("possible_duplicate");
    }

    const confidence = Number.isFinite(entry.confidence) ? Math.min(1, Math.max(0, entry.confidence)) : 0;
    if (confidence < CONFIG.lowConfidence) flags.push("low_confidence");

    return {
      draftId: ctx.idFactory ? ctx.idFactory(i) : `d${i}`,
      amount,
      type,
      categoryKey,
      merchantNorm,
      note,
      date,
      confidence,
      flags,
    };
  });
}
