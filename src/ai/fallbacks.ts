import { renderAnswer, validateAnswer, type Locale } from "./grounding";

type Result = Record<string, unknown>;

const GENERIC: Record<Locale, string> = {
  en: "Here are the results.",
  ar: "دي النتائج.",
};

/**
 * Fixed-sentence templates, one per SPEC §11 tool. Each is a string with
 * `{{t1.field}}` placeholders rendered against `{ t1: result }`, so fallbacks
 * are grounded by construction. No advice verbs, no causes. Branching is on
 * result values only; no number is ever written outside a placeholder.
 */
const TEMPLATES: Record<string, (r: Result, l: Locale) => string> = {
  parse_entries: (_r, l) =>
    l === "en" ? "I found {{t1.count}} entries. Review them below." : "عدد العمليات: {{t1.count}}. راجعها تحت.",

  safe_to_spend: (r, l) => {
    if (r.reason === "overspent") {
      return l === "en"
        ? "You have spent more than your available budget this cycle. Days left: {{t1.daysRemaining}}."
        : "صرفت أكتر من المتاح في الدورة دي. الأيام المتبقية: {{t1.daysRemaining}}.";
    }
    return l === "en"
      ? "Safe to spend: {{t1.safePerDay}} per day. Available: {{t1.available}}. Days left: {{t1.daysRemaining}}."
      : "الآمن للصرف: {{t1.safePerDay}} في اليوم. المتاح: {{t1.available}}. الأيام المتبقية: {{t1.daysRemaining}}.";
  },

  afford_check: (r, l) => {
    const short = typeof r.shortfall === "number" && r.shortfall > 0;
    if (short) {
      return l === "en"
        ? "After this purchase, available would be {{t1.availableAfter}}. Shortfall: {{t1.shortfall}}."
        : "بعد الشراء المتاح هيبقى {{t1.availableAfter}}. العجز: {{t1.shortfall}}.";
    }
    return l === "en"
      ? "After this purchase, available would be {{t1.availableAfter}}. Safe to spend per day would be {{t1.newSafePerDay}}."
      : "بعد الشراء المتاح هيبقى {{t1.availableAfter}}. الآمن للصرف في اليوم هيبقى {{t1.newSafePerDay}}.";
  },

  goal_plan: (r, l) => {
    if (r.feasible === "unknown") {
      return l === "en"
        ? "Not enough history to judge yet. Required per month: {{t1.required}}."
        : "مفيش تاريخ كفاية للحكم لسه. المطلوب شهريا: {{t1.required}}.";
    }
    const hasMean = typeof r.meanSurplus === "number";
    if (r.feasible === true) {
      return l === "en"
        ? hasMean
          ? "Required per month: {{t1.required}}. Average monthly surplus: {{t1.meanSurplus}}. It fits."
          : "Required per month: {{t1.required}}. It fits."
        : hasMean
          ? "المطلوب شهريا: {{t1.required}}. متوسط الفائض الشهري: {{t1.meanSurplus}}. ده مناسب."
          : "المطلوب شهريا: {{t1.required}}. ده مناسب.";
    }
    return l === "en"
      ? "Required per month: {{t1.required}}. Average monthly surplus: {{t1.meanSurplus}}. It does not fit yet."
      : "المطلوب شهريا: {{t1.required}}. متوسط الفائض الشهري: {{t1.meanSurplus}}. ده مش مناسب لسه.";
  },

  detect_recurring: (_r, l) =>
    l === "en"
      ? "Recurring series found: {{t1.seriesCount}}. Price changes: {{t1.priceChangeCount}}."
      : "المدفوعات المتكررة: {{t1.seriesCount}}. تغييرات الأسعار: {{t1.priceChangeCount}}.",

  get_findings: (_r, l) =>
    l === "en" ? "Findings: {{t1.count}}. See the cards below." : "الملاحظات: {{t1.count}}. شوفها في الكروت تحت.",

  month_summary: (_r, l) =>
    l === "en"
      ? "Total for the cycle: {{t1.total}} across {{t1.recordCount}} records."
      : "إجمالي الدورة: {{t1.total}}. عدد العمليات: {{t1.recordCount}}.",

  category_total: (_r, l) =>
    l === "en" ? "Total: {{t1.total}} across {{t1.count}} records." : "الإجمالي: {{t1.total}}. عدد العمليات: {{t1.count}}.",

  compare_periods: (_r, l) =>
    l === "en"
      ? "First period: {{t1.a.total}}. Second period: {{t1.b.total}}. Difference: {{t1.difference.amount}}."
      : "الفترة الأولى: {{t1.a.total}}. الفترة التانية: {{t1.b.total}}. الفرق: {{t1.difference.amount}}.",

  search_records: (r, l) => {
    // type 'all' carries separate expense and income totals instead of one mixed total.
    if (typeof r.total !== "number" && typeof r.expense === "object" && typeof r.income === "object") {
      return l === "en"
        ? "Found {{t1.count}} records. Expenses: {{t1.expense.total}}. Income: {{t1.income.total}}."
        : "عدد العمليات: {{t1.count}}. المصروفات: {{t1.expense.total}}. الدخل: {{t1.income.total}}.";
    }
    return l === "en" ? "Found {{t1.count}} records totaling {{t1.total}}." : "عدد العمليات: {{t1.count}}. إجماليها: {{t1.total}}.";
  },
};

export const FALLBACK_TOOLS: readonly string[] = Object.keys(TEMPLATES);

/** The raw template (placeholders unrendered). Generic text for unknown tools. */
export function fallbackTemplate(toolName: string, result: Result, locale: Locale): string {
  const make = Object.hasOwn(TEMPLATES, toolName) ? TEMPLATES[toolName] : undefined;
  return make ? make(result, locale) : GENERIC[locale];
}

/**
 * Fixed sentence for a tool result. If the result lacks the fields the
 * template needs, returns the generic no-number sentence instead of throwing.
 */
export function fallbackAnswer(toolName: string, result: Result, locale: Locale): string {
  const tpl = fallbackTemplate(toolName, result, locale);
  if (!validateAnswer(tpl, { t1: result }).ok) return GENERIC[locale];
  return renderAnswer(tpl, { t1: result }, locale);
}
