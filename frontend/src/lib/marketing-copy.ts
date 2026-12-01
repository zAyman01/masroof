import type { Lang } from "./i18n";

export type MarketingCopy = Record<
  | "metaTitle" | "metaDescription" | "langToggle" | "langToggleTo"
  | "headline" | "sub" | "cta" | "ctaSecondary" | "exampleLabel"
  | "mockUser" | "mockReply" | "mockRow1" | "mockRow2" | "mockSave"
  | "howTitle" | "step1Title" | "step1Body" | "step2Title" | "step2Body" | "step3Title" | "step3Body"
  | "shotTitle" | "shotBody" | "shotNote"
  | "coachTitle" | "coachBody" | "coachFindingTitle" | "coachFindingBody"
  | "trustTitle" | "trust1Title" | "trust1Body" | "trust2Title" | "trust2Body" | "trust3Title" | "trust3Body"
  | "footerNote",
  string
>;

const ar: MarketingCopy = {
  metaTitle: "مصروف — قول صرفت إيه، واعرف تقدر تصرف كام النهارده",
  metaDescription: "سجّل مصاريفك بصوتك أو بالكتابة، وشوف لوحة بتقولك تقدر تصرف كام النهارده. كل رقم بيتحسب بكود، ومفيش حاجة بتتحفظ غير لما تدوس حفظ.",
  langToggle: "English",
  langToggleTo: "en",
  headline: "قول صرفت إيه، واعرف تقدر تصرف كام النهارده",
  sub: "اكتب أو قول «دفعت ٢٥٠ بنزين» وهنسجّلها. وكل يوم هتشوف رقم واحد واضح: المتاح ليك النهارده.",
  cta: "ابدأ دلوقتي",
  ctaSecondary: "إزاي بيشتغل",
  exampleLabel: "مثال توضيحي",
  mockUser: "دفعت ٢٥٠ بنزين و١٢٠ في السوبرماركت",
  mockReply: "ده اللي سمعته. راجعه واضغط حفظ.",
  mockRow1: "بنزين",
  mockRow2: "سوبرماركت",
  mockSave: "حفظ",
  howTitle: "إزاي بيشتغل",
  step1Title: "قولها",
  step1Body: "اكتب أو سجّل صوتك: «دفعت ٢٥٠ بنزين». بالعربي أو بالإنجليزي.",
  step2Title: "اضغط حفظ",
  step2Body: "هتشوف البنود جاهزة قدامك. راجعها، عدّل لو عايز، واضغط حفظ. مفيش حاجة بتتسجل من غير ما تضغط.",
  step3Title: "شوف رقم النهارده",
  step3Body: "لوحة بتقولك تقدر تصرف كام في اليوم لحد آخر الدورة، ومعاها رسومات توضح فلوسك رايحة فين.",
  shotTitle: "لوحة بتوضّح فلوسك",
  shotBody: "الدخل مقابل المصروف في الدورة، وأكتر الفئات اللي بتصرف فيها. كل رقم محسوب من بنودك.",
  shotNote: "بيانات مثال، مش حسابك.",
  coachTitle: "ملاحظات على صرفك",
  coachBody: "مصروف بيقرا بنودك ويقولك على الحاجات اللي تستاهل تبص عليها، وكل ملاحظة معاها البنود اللي اتبنت عليها.",
  coachFindingTitle: "اشتراك غلي عن آخر مرة",
  coachFindingBody: "الاشتراك ده كان أرخص في الشهور اللي فاتت وبقى أغلى. راجعه لو مش محتاجه بالسعر ده.",
  trustTitle: "ليه تثق فيه",
  trust1Title: "الأرقام بتتحسب بكود",
  trust1Body: "المساعد مش بيألف أرقام. كل رقم بيطلع من حسابات ثابتة على بنودك، ومعاه البنود اللي اتحسب منها.",
  trust2Title: "مفيش حفظ من غير موافقتك",
  trust2Body: "أي حاجة بتقولها بتظهر لك الأول. لازم تدوس حفظ، وتقدر تتراجع بعدها.",
  trust3Title: "بياناتك فضلة معاك",
  trust3Body: "مفيش بيع بيانات ولا إعلانات. بنودك بتتستخدم عشان تحسب لك إنت بس.",
  footerNote: "مصروف. أداة لتنظيم مصاريفك، مش نصيحة مالية.",
};

const en: MarketingCopy = {
  metaTitle: "Masroof — say what you spent, know what is safe today",
  metaDescription: "Log expenses by voice or text and see how much you can spend today. Every number is calculated by code, and nothing is saved until you tap Save.",
  langToggle: "عربي",
  langToggleTo: "ar",
  headline: "Say what you spent, know what is safe today",
  sub: "Type or say “I paid 250 for fuel” and it is logged. Every day you see one clear number: what you can spend today.",
  cta: "Get started",
  ctaSecondary: "How it works",
  exampleLabel: "Example",
  mockUser: "I paid 250 for fuel and 120 at the supermarket",
  mockReply: "Here's what I heard. Check it and tap Save.",
  mockRow1: "Fuel",
  mockRow2: "Supermarket",
  mockSave: "Save",
  howTitle: "How it works",
  step1Title: "Say it",
  step1Body: "Type or record your voice: “I paid 250 for fuel”. In Arabic or English.",
  step2Title: "Tap Save",
  step2Body: "You see the entries ready. Check them, edit if you like, and tap Save. Nothing is recorded without that tap.",
  step3Title: "See today's number",
  step3Body: "A dashboard shows what you can spend per day until the cycle ends, with charts of where your money goes.",
  shotTitle: "A dashboard that explains your money",
  shotBody: "Income against spending across the cycle, and the categories that take most of it. Every number is computed from your records.",
  shotNote: "Example data, not your account.",
  coachTitle: "Notes on your spending",
  coachBody: "Masroof reads your records and points out what deserves a look. Each note comes with the records it was built from.",
  coachFindingTitle: "A subscription costs more than before",
  coachFindingBody: "This subscription was cheaper in earlier months and went up. Review it if you do not need it at this price.",
  trustTitle: "Why you can trust it",
  trust1Title: "Numbers are calculated by code",
  trust1Body: "The assistant does not make numbers up. Every figure comes from fixed calculations over your records, with the records shown.",
  trust2Title: "Nothing saved without your tap",
  trust2Body: "Whatever you say shows up for review first. You tap Save, and you can undo afterwards.",
  trust3Title: "Your data stays yours",
  trust3Body: "No selling data and no ads. Your records are used to calculate for you only.",
  footerNote: "Masroof helps you organise spending. It is not financial advice.",
};

export function marketingCopy(lang: Lang): MarketingCopy {
  return lang === "ar" ? ar : en;
}
