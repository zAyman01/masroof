import { foldText } from "@masroof/domain/text";

/** Expense category keys (SPEC §5 seed). Kept in sync with src/db/categories.ts by a test. */
export const EXPENSE_CATEGORY_KEYS = [
  "rent",
  "electricity",
  "water",
  "gas",
  "education",
  "internet_mobile",
  "subscriptions",
  "groceries",
  "health",
  "transport_fuel",
  "eating_out",
  "coffee_snacks",
  "shopping",
  "other",
] as const;

/** Income category keys (SPEC §5 seed). */
export const INCOME_CATEGORY_KEYS = ["salary", "other_income"] as const;

export type CategoryKey = (typeof EXPENSE_CATEGORY_KEYS)[number] | (typeof INCOME_CATEGORY_KEYS)[number];

const EXPENSE_SET: ReadonlySet<string> = new Set(EXPENSE_CATEGORY_KEYS);
const INCOME_SET: ReadonlySet<string> = new Set(INCOME_CATEGORY_KEYS);

export function isCategoryKey(key: string): key is CategoryKey {
  return EXPENSE_SET.has(key) || INCOME_SET.has(key);
}

/**
 * Keyword rules, Arabic and English. Matched case-insensitively against the normalized
 * merchant + note, after the same Arabic letter unification as `normalizeMerchant` (`foldText`, uncapped)
 * (so `أكل` matches `اكل`, `قهوة` matches `قهوه`). Object order is match priority:
 * the first category with a hit wins, so specific bills come before broad spending.
 * Latin keywords match at a word start (`gas` hits `gas bill`, not `vegas`).
 * Short Arabic keywords (one word, at most 4 letters after folding) must be a whole token,
 * allowing a leading `ال`/`ب`/`ل`/`و` (and `بال`/`وال`/`لل`) and a short suffix
 * (`ي ه ك ت نا ها هم`): `الغاز` and `اكلة` match, `غازية`, `دواجن` and `مشاكل` do not.
 * Longer Arabic keywords and phrases match as substrings (`ماركت` hits `سوبرماركت`).
 */
export const KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  rent: ["ايجار", "إيجار", "rent"],
  electricity: ["كهرباء", "electricity"],
  // Bare `مياه`/`ميه` is not a keyword: bottled water is groceries, and `ميه` is also "100".
  water: ["فاتورة مياه", "فاتورة المياه", "فاتورة ميه", "فاتورة الميه", "عداد المياه", "عداد الميه", "water bill"],
  gas: ["غاز", "انبوبة", "أنبوبة", "gas bill"],
  education: ["مدرسة", "جامعة", "دروس", "كورس", "مصاريف دراسة", "tuition", "school", "course"],
  internet_mobile: ["انترنت", "إنترنت", "فودافون", "اتصالات", "اورنج", "رصيد", "شحن", "vodafone", "etisalat", "wifi", "internet"],
  subscriptions: ["اشتراك", "نتفليكس", "سبوتيفاي", "شاهد", "netflix", "spotify", "anghami", "subscription"],
  health: ["صيدلية", "دوا", "دواء", "ادوية", "دكتور", "طبيب", "مستشفى", "عيادة", "تحاليل", "pharmacy", "doctor", "hospital", "clinic"],
  transport_fuel: [
    "بنزين",
    "بنزينة",
    "وقود",
    "سولار",
    "اوبر",
    "أوبر",
    "تاكسي",
    "مترو",
    "ميكروباص",
    "توك توك",
    "اتوبيس",
    "fuel",
    "petrol",
    "uber",
    "careem",
    "indrive",
    "taxi",
  ],
  coffee_snacks: ["قهوة", "كافيه", "ستاربكس", "سناكس", "شيبسي", "عصير", "حلويات", "شاي", "coffee", "cafe", "starbucks", "snack"],
  eating_out: [
    "مطعم",
    "مطاعم",
    "أكل",
    "عشاء",
    "غداء",
    "فطار",
    "بيتزا",
    "شاورما",
    "كشري",
    "برجر",
    "طلبات",
    "كنتاكي",
    "ماكدونالدز",
    "restaurant",
    "pizza",
    "burger",
    "mcdonald",
    "kfc",
    "talabat",
    "elmenus",
  ],
  groceries: ["سوبرماركت", "ماركت", "بقالة", "خضار", "فاكهة", "كارفور", "هايبر", "carrefour", "supermarket", "grocery", "spinneys", "hyper"],
  shopping: ["ملابس", "هدوم", "حذاء", "جزمة", "اثاث", "أثاث", "الكترونيات", "امازون", "shopping", "amazon", "zara", "ikea"],
  salary: ["راتب", "مرتب", "ماهية", "salary", "payroll"],
};

const ASCII_ONLY = /^[\x20-\x7e]+$/;
const REGEX_SPECIALS = /[.*+?^${}()|[\]\\]/g;
const SHORT_ARABIC_MAX = 4;
/** Arabic letters (hamza through yeh), as a character-class range for `new RegExp`. */
const AR_LETTER = "\\u0621-\\u064A";
const AR_PREFIX = "(?:[وبل]?ال|لل|[وبل])?";
const AR_SUFFIX = "(?:نا|ها|هم|[يهكت])?";

type CompiledRule = { key: string; arabic: string[]; patterns: RegExp[] };

function escapeRe(s: string): string {
  return s.replace(REGEX_SPECIALS, "\\$&");
}

const RULES: readonly CompiledRule[] = Object.entries(KEYWORDS).map(([key, words]) => {
  const arabic: string[] = [];
  const patterns: RegExp[] = [];
  for (const word of words) {
    const norm = foldText(word);
    if (ASCII_ONLY.test(norm)) patterns.push(new RegExp(`(?<![a-z])${escapeRe(norm)}`));
    else if (norm.length <= SHORT_ARABIC_MAX && !norm.includes(" ")) {
      patterns.push(new RegExp(`(?<![${AR_LETTER}])${AR_PREFIX}${escapeRe(norm)}${AR_SUFFIX}(?![${AR_LETTER}])`));
    } else arabic.push(norm);
  }
  return { key, arabic, patterns };
});

function matchKeyword(haystack: string, allowed: ReadonlySet<string>): string | undefined {
  if (haystack === "") return undefined;
  for (const rule of RULES) {
    if (!allowed.has(rule.key)) continue;
    if (rule.arabic.some((w) => haystack.includes(w)) || rule.patterns.some((re) => re.test(haystack))) return rule.key;
  }
  return undefined;
}

/**
 * Category key for an entry. Order: merchant memory (a user's correction beats every rule),
 * then keyword rules on the merchant, then keyword rules on the note, then Gemini's guess. A key is only accepted if it is known and of the
 * entry's kind: income never gets an expense category and vice versa. `extraKeys` are the
 * user's own categories, so a guess or memory entry can name one. Fallback is `other`
 * (expense) or `other_income` (income). Memory is looked up by `merchantNorm` only.
 */
export function categorize(
  merchantNorm: string,
  note: string,
  guess: string,
  memory: Record<string, string>,
  type: "income" | "expense" = "expense",
  extraKeys: readonly string[] = [],
): string {
  const base = type === "income" ? INCOME_SET : EXPENSE_SET;
  const allowed: ReadonlySet<string> = extraKeys.length > 0 ? new Set([...base, ...extraKeys]) : base;
  const fallback = type === "income" ? "other_income" : "other";

  if (Object.hasOwn(memory, merchantNorm)) {
    const remembered = memory[merchantNorm];
    if (allowed.has(remembered)) return remembered;
  }
  const byKeyword = matchKeyword(foldText(merchantNorm), allowed) ?? matchKeyword(foldText(note), allowed);
  if (byKeyword) return byKeyword;
  if (allowed.has(guess)) return guess;
  return fallback;
}
