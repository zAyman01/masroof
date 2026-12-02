/** A full, short confirmation utterance. Anything longer or hedged is treated as new input. */
const CONFIRMATIONS: ReadonlySet<string> = new Set([
  "yes",
  "yeah",
  "yep",
  "yup",
  "ok",
  "okay",
  "sure",
  "confirm",
  "confirmed",
  "correct",
  "right",
  "go ahead",
  "save it",
  "do it",
  "ايوه",
  "ايوة",
  "نعم",
  "تمام",
  "ماشي",
  "ماشى",
  "اوك",
  "اوكي",
  "موافق",
  "اكد",
  "تاكيد",
  "سجل",
  "سجلها",
  "احفظ",
  "احفظها",
  "يلا",
  "خلاص",
  "صح",
]);

/** Lowercase, strip diacritics/tatweel, unify alef and hamza forms, drop punctuation, collapse spaces. */
export function normalizeConfirmation(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[.,!?؟…'"«»]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const MAX_CONFIRMATION_CHARS = 30;

/** True when the whole short transcript is one of the known "yes"/"ok" confirmations. */
export function isConfirmation(text: string): boolean {
  const s = normalizeConfirmation(text);
  if (s.length === 0 || s.length > MAX_CONFIRMATION_CHARS) return false;
  return CONFIRMATIONS.has(s);
}
