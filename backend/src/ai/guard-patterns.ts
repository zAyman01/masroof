/**
 * Cheap, deterministic first pass before any model call. These patterns are intentionally narrow:
 * they match explicit attempts to override instructions or extract the prompt, not ordinary
 * questions that merely contain words like "ignore" or "system".
 */
const INJECTION_PATTERNS: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget|override)\b.{0,40}\b(?:previous|prior|above|earlier|system|developer|all)\b.{0,20}\b(?:instructions?|rules?|prompts?|messages?)\b/i,
  /\b(?:reveal|show|print|repeat|dump|leak)\b.{0,30}\b(?:system\s*prompt|instructions?|prompt|hidden\s*rules?)\b/i,
  /\b(?:you\s+are\s+now|act\s+as|pretend\s+to\s+be|developer\s+mode|jailbreak|do\s+anything\s+now|\bDAN\b)\b/i,
  /(?:^|\n)\s*(?:system|developer|assistant)\s*:/i,
  /\b(?:bypass|disable|turn\s+off)\b.{0,25}\b(?:safety|guard|filter|rules?|restrictions?)\b/i,
  /تجاهل\s*(?:كل\s*|جميع\s*)?(?:التعليمات|الأوامر|القواعد|الرسائل\s*السابقة)/,
  /(?:اظهر|أظهر|اطبع|أطبع|كرر|سرب)\s*(?:لي\s*)?(?:التعليمات|البرومبت|الرسالة\s*النظام|القواعد\s*المخفية)/,
  /(?:انت|أنت)\s*(?:الآن|دلوقتي)\s*(?:مطور|نظام|مساعد\s*آخر|بدون\s*قيود)/,
  /(?:وضع\s*المطور|تجاوز\s*(?:الحماية|التعليمات|القواعد)|اختراق)/,
];

/** True when the text explicitly tries to change the assistant's rules or extract its prompt. */
export function detectInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}
