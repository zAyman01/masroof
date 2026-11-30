import type { Draft, Flag } from "@/ai/postprocess";
import { toPiasters } from "@/domain/money";
import type { Piasters } from "@/domain/types";
import type { DictKey } from "./i18n";

export type EntrySource = "voice" | "text" | "form";

/** Body of POST /api/entries. */
export type EntriesPayload = {
  batchId: string;
  source: EntrySource;
  entries: Draft[];
  corrected: { merchantNorm: string; categoryKey: string }[];
};

/** EGP text typed by the user ("1,250", "١٢٥٠", "99.5") -> positive piasters, or null. */
export function egpTextToPiasters(text: string): Piasters | null {
  try {
    const p = toPiasters(text.replace(/[,٬\s]/g, "").replace(/٫/g, "."));
    return p > 0 ? p : null;
  } catch {
    return null;
  }
}

/** Piasters -> plain EGP text for an input ("250", "99.50"). 0 or less gives "". */
export function piastersToEgpText(p: Piasters): string {
  if (!Number.isInteger(p) || p <= 0) return "";
  const pounds = Math.floor(p / 100);
  const cents = p % 100;
  return cents === 0 ? String(pounds) : `${pounds}.${String(cents).padStart(2, "0")}`;
}

const FLAG_REASON: Record<Flag, DictKey> = {
  amount_invalid: "flagAmountInvalid",
  date_out_of_range: "flagDateOutOfRange",
  possible_duplicate: "flagPossibleDuplicate",
  low_confidence: "flagLowConfidence",
};

/** The dictionary key explaining a validation flag. */
export function flagReasonKey(flag: Flag): DictKey {
  return FLAG_REASON[flag];
}

/** Which confirm-card field a flag outlines. 'entry' outlines the whole entry. */
export function flagField(flag: Flag): "amount" | "date" | "entry" {
  if (flag === "amount_invalid") return "amount";
  if (flag === "date_out_of_range") return "date";
  return "entry";
}

/** /api/parse error status -> what the UI does: a message key, or go to setup. */
export function parseErrorAction(status: number): { kind: "setup" } | { kind: "message"; key: DictKey } {
  switch (status) {
    case 409:
      return { kind: "setup" };
    case 503:
      return { kind: "message", key: "errAiNotConfigured" };
    case 422:
      return { kind: "message", key: "errUnderstand" };
    case 502:
      return { kind: "message", key: "errAiUnavailable" };
    case 413:
      return { kind: "message", key: "audioTooLarge" };
    case 415:
      return { kind: "message", key: "errUnsupportedAudio" };
    default:
      return { kind: "message", key: "errBadInput" };
  }
}

/**
 * Drafts whose category the user changed, as merchant-memory corrections. Matched by draftId;
 * drafts without a merchant are skipped; one item per merchant (the last edit wins).
 */
export function computeCorrected(original: Draft[], edited: Draft[]): EntriesPayload["corrected"] {
  const before = new Map(original.map((d) => [d.draftId, d.categoryKey]));
  const out = new Map<string, string>();
  for (const d of edited) {
    const was = before.get(d.draftId);
    if (was === undefined || was === d.categoryKey) continue;
    const merchant = d.merchantNorm.trim();
    if (!merchant) continue;
    out.set(merchant, d.categoryKey);
  }
  return [...out].map(([merchantNorm, categoryKey]) => ({ merchantNorm, categoryKey }));
}

export function buildEntriesPayload(
  batchId: string,
  source: EntrySource,
  original: Draft[],
  edited: Draft[],
): EntriesPayload {
  return { batchId, source, entries: edited, corrected: computeCorrected(original, edited) };
}

export type FormFields = {
  amount: string;
  type: "income" | "expense";
  categoryKey: string;
  date: string;
  note: string;
};

/** A form entry as a draft for the confirm card, or null when the amount is invalid. */
export function formToDraft(f: FormFields): Draft | null {
  const amount = egpTextToPiasters(f.amount);
  if (amount === null) return null;
  return {
    draftId: "form-0",
    amount,
    type: f.type,
    categoryKey: f.categoryKey,
    merchantNorm: "",
    note: f.note.trim().slice(0, 200),
    date: f.date,
    confidence: 1,
    flags: [],
  };
}
