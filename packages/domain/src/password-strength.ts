/**
 * Password strength, shared by the form that draws the meter and the API that enforces it.
 * Pure and deterministic, so "medium" means exactly the same thing in the browser and on the
 * server; the API never trusts the meter's verdict.
 *
 * Levels:
 *  - weak: any rule in `unmet` is not satisfied (or the password is too long).
 *  - medium: every rule satisfied.
 *  - strong: every rule satisfied, four character classes, and at least 12 characters (or three
 *    classes and at least 16).
 */
export type PasswordStrengthLevel = "weak" | "medium" | "strong";

export type PasswordRule = "length" | "variety" | "patterns" | "common" | "personal";

export type PasswordStrength = {
  level: PasswordStrengthLevel;
  /** Rules not yet satisfied, in checklist order. Empty unless `level` is "weak". */
  unmet: PasswordRule[];
};

export const PASSWORD_MIN_CHARS = 10;
export const PASSWORD_MAX_CHARS = 128;
/** The floor the API enforces: anything below `medium` is rejected. */
export const MIN_ACCEPTED_LEVEL: PasswordStrengthLevel = "medium";

export type PasswordStrengthOptions = {
  /**
   * Words that must not appear in the password (an email's local part, the product name).
   * The server passes the account's own context; the meter passes what it has.
   */
  contextWords?: readonly string[];
};

/** Common passwords, checked case-insensitively on the whole value. */
const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  "1234567890",
  "12345678910",
  "123123123",
  "1111111111",
  "0000000000",
  "password12",
  "password123",
  "password1234",
  "passw0rd123",
  "p@ssw0rd123",
  "p@ssword123",
  "qwertyuiop",
  "qwerty1234",
  "qwerty12345",
  "qwertyuiop1",
  "iloveyou12",
  "iloveyou123",
  "welcome123",
  "welcome1234",
  "letmein123",
  "admin12345",
  "administrator",
  "administrator1",
  "football12",
  "football123",
  "baseball12",
  "superman12",
  "superman123",
  "monkey1234",
  "dragon1234",
  "abc1234567",
  "abcd123456",
  "asdfghjkl1",
  "zaq12wsxcde",
  "1qaz2wsx3edc",
  "trustno1234",
  "sunshine12",
  "princess12",
  "whatever12",
  "freedom123",
  "starwars12",
  "masroof123",
  "masroof1234",
  "masroof2024",
  "masroof2025",
  "masroof2026",
  "egypt12345",
  "cairo12345",
]);

/** Base words that fail even when suffixed with digits or symbols: `Password123!` is common. */
const COMMON_BASES: ReadonlySet<string> = new Set([
  "password",
  "passwords",
  "passw0rd",
  "p@ssw0rd",
  "qwerty",
  "qwertyuiop",
  "iloveyou",
  "welcome",
  "admin",
  "administrator",
  "letmein",
  "monkey",
  "dragon",
  "football",
  "baseball",
  "superman",
  "sunshine",
  "princess",
  "whatever",
  "freedom",
  "starwars",
  "trustno",
  "asdfghjkl",
  "zaq12wsx",
  "masroof",
  "egypt",
  "cairo",
  "changeme",
  "secret",
]);

const LOWER_RE = /\p{Ll}/u;
const UPPER_RE = /\p{Lu}/u;
/** Letters without case, such as Arabic: one letter class, not two. */
const CASELESS_LETTER_RE = /\p{Lo}/u;
const DIGIT_RE = /\p{N}/u;
const SYMBOL_RE = /[^\p{L}\p{N}]/u;

function characterClasses(password: string): number {
  const lower = LOWER_RE.test(password);
  const upper = UPPER_RE.test(password);
  const caseless = CASELESS_LETTER_RE.test(password);
  let classes = 0;
  if (lower) classes += 1;
  if (upper) classes += 1;
  if (caseless) classes += 1;
  if (DIGIT_RE.test(password)) classes += 1;
  if (SYMBOL_RE.test(password)) classes += 1;
  return classes;
}

/** Four or more of the same character in a row (`aaaa`), or a run of 4+ sequential ASCII chars. */
function hasTrivialPattern(password: string): boolean {
  let repeated = 1;
  let ascending = 1;
  let descending = 1;
  for (let i = 1; i < password.length; i += 1) {
    const prev = password.charCodeAt(i - 1);
    const cur = password.charCodeAt(i);
    repeated = cur === prev ? repeated + 1 : 1;
    if (repeated >= 4) return true;

    const sequential =
      (prev >= 0x30 && prev <= 0x39) || (prev >= 0x41 && prev <= 0x5a) || (prev >= 0x61 && prev <= 0x7a);
    if (sequential && cur === prev + 1) {
      ascending += 1;
    } else {
      ascending = 1;
    }
    if (sequential && cur === prev - 1) {
      descending += 1;
    } else {
      descending = 1;
    }
    if (ascending >= 4 || descending >= 4) return true;
  }
  return false;
}

function isCommon(password: string): boolean {
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return true;
  // Collapse punctuation and trailing digits so `Password!2024` still resolves to its base word.
  const base = lower.replace(/[^a-z0-9]/g, "").replace(/\d+$/, "");
  return base.length >= 4 && COMMON_BASES.has(base);
}

function containsContextWord(password: string, contextWords: readonly string[] | undefined): boolean {
  if (!contextWords || contextWords.length === 0) return false;
  const lower = password.toLowerCase();
  for (const word of contextWords) {
    const needle = word.trim().toLowerCase();
    if (needle.length >= 4 && lower.includes(needle)) return true;
  }
  return false;
}

export function passwordStrength(password: string, options: PasswordStrengthOptions = {}): PasswordStrength {
  const lengthOk = password.length >= PASSWORD_MIN_CHARS && password.length <= PASSWORD_MAX_CHARS;
  const classes = characterClasses(password);
  const varietyOk = classes >= 3;
  const patternsOk = !hasTrivialPattern(password);
  const commonOk = !isCommon(password);
  const personalOk = !containsContextWord(password, options.contextWords);

  const unmet: PasswordRule[] = [];
  if (!lengthOk) unmet.push("length");
  if (!varietyOk) unmet.push("variety");
  if (!patternsOk) unmet.push("patterns");
  if (!commonOk) unmet.push("common");
  if (!personalOk) unmet.push("personal");

  if (unmet.length > 0) return { level: "weak", unmet };

  const strong = (classes >= 4 && password.length >= 12) || (classes >= 3 && password.length >= 16);
  return { level: strong ? "strong" : "medium", unmet };
}

/** True when the password meets the enforced floor (`medium` or `strong`). */
export function isPasswordAccepted(password: string, options: PasswordStrengthOptions = {}): boolean {
  return passwordStrength(password, options).level !== "weak";
}

/** Words from an email address that a password must not contain (local part and its tokens). */
export function contextWordsFromEmail(email: string): string[] {
  const local = (email.split("@")[0] ?? "").trim().toLowerCase();
  const words = new Set<string>();
  if (local.length >= 4) words.add(local);
  for (const token of local.split(/[^a-z0-9]+/i)) {
    if (token.length >= 4) words.add(token);
  }
  return [...words];
}
