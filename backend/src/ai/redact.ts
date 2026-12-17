/**
 * Removes structured identifiers from what is sent to a model provider.
 *
 * The assistant reads the user's own ledger, so the money is the point; but the free text the
 * user types can carry an email address, a phone number, a national id or a card number, and
 * those do not need to leave the device to answer a budgeting question.
 *
 * The redactor is per turn and reversible: the placeholders are recorded, so the server can put
 * the original text back when it needs it. That matters for `parse_entries`, where the model
 * hands back the user's own words and the API must save what the user actually said, not the
 * placeholder.
 *
 * Names are not redacted. A name cannot be told apart from a merchant reliably in Egyptian
 * Arabic, and the merchant names in the ledger are the signal the assistant needs to advise
 * precisely. Redacting the names in the chat text while leaving the names in the merchant
 * fields would be theatre.
 */

export type Redactor = {
  /** The text with every structured identifier replaced by a placeholder. */
  redact(text: string): string;
  /** The text with the placeholders put back. */
  restore(text: string): string;
};

type Kind = "EMAIL" | "PHONE" | "ID" | "IBAN" | "CARD";

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const IBAN = /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g;
// An Egyptian national id: fourteen digits that start with 2 or 3.
const NATIONAL_ID = /\b[23]\d{13}\b/g;
// A card number: thirteen to nineteen digits, optionally grouped.
const CARD_CANDIDATE = /\b(?:\d[ -]?){12,18}\d\b/g;
const INTERNATIONAL_PHONE = /\+\d{9,15}/g;
const EGYPT_MOBILE = /\b01[0125]\d{8}\b/g;
const EGYPT_LANDLINE = /\b0\d{8,9}\b/g;

function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = digits.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) return false;
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

/**
 * Creates a redactor for one turn.
 *
 * The same value always gets the same placeholder, so the model can tell that two mentions of
 * `[EMAIL_1]` are the same address.
 */
export function createRedactor(): Redactor {
  const original = new Map<string, string>();
  const counters = new Map<Kind, number>();

  const placeholder = (kind: Kind, value: string): string => {
    const key = `${kind}:${value}`;
    const known = original.get(key);
    if (known) return known;
    const next = (counters.get(kind) ?? 0) + 1;
    counters.set(kind, next);
    const token = `[${kind}_${next}]`;
    original.set(key, token);
    return token;
  };

  const redact = (text: string): string => {
    if (!text) return text;
    let out = text;
    out = out.replace(EMAIL, (match) => placeholder("EMAIL", match.toLowerCase()));
    out = out.replace(IBAN, (match) => placeholder("IBAN", match.replace(/\s/g, "").toUpperCase()));
    out = out.replace(NATIONAL_ID, (match) => placeholder("ID", match));
    out = out.replace(CARD_CANDIDATE, (match) => {
      const digits = match.replace(/[ -]/g, "");
      if (digits.length < 13 || digits.length > 19) return match;
      return luhnValid(digits) ? placeholder("CARD", digits) : match;
    });
    out = out.replace(INTERNATIONAL_PHONE, (match) => placeholder("PHONE", match));
    out = out.replace(EGYPT_MOBILE, (match) => placeholder("PHONE", match));
    out = out.replace(EGYPT_LANDLINE, (match) => placeholder("PHONE", match));
    return out;
  };

  const restore = (text: string): string => {
    if (!text) return text;
    let out = text;
    for (const [key, token] of original) {
      const separator = key.indexOf(":");
      out = out.split(token).join(key.slice(separator + 1));
    }
    return out;
  };

  return { redact, restore };
}
