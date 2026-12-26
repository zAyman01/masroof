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
  list_daftar: (_r, l) => l === "en"
    ? "Personal debts: {{t1.debts.count}}. Remaining: {{t1.debts.total}}. Installment plans: {{t1.installments.count}}. Game'ya plans: {{t1.gameyas.count}}."
    : "الديون الشخصية: {{t1.debts.count}}. المتبقي: {{t1.debts.total}}. خطط الأقساط: {{t1.installments.count}}. الجمعيات: {{t1.gameyas.count}}.",
  get_daftar_schedule: (_r, l) => l === "en"
    ? "Remaining: {{t1.remaining.amount}}. Paid: {{t1.paid.amount}}."
    : "المتبقي: {{t1.remaining.amount}}. المدفوع: {{t1.paid.amount}}.",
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

  list_goals: (_r, l) =>
    l === "en" ? "You have {{t1.count}} goals." : "عندك {{t1.count}} أهداف.",

  get_settings_overview: (_r, l) =>
    l === "en"
      ? "Salary: {{t1.salary.amount}}. Pay day: {{t1.payDay}}. Fixed items: {{t1.fixedCount}}. Active targets: {{t1.targetCount}}."
      : "المرتب: {{t1.salary.amount}}. يوم القبض: {{t1.payDay}}. البنود الثابتة: {{t1.fixedCount}}. الحدود المعتمدة: {{t1.targetCount}}.",

  propose_goal: (r, l) => {
    if (r.feasible === true) {
      return l === "en"
        ? "Goal prepared for {{t1.target.amount}} (required {{t1.required}} per month). Confirm it on the card below."
        : "جهّزت الهدف بمبلغ {{t1.target.amount}} (المطلوب شهريا: {{t1.required}}). أكده من الكارت تحت.";
    }
    if (r.feasible === false) {
      return l === "en"
        ? "Goal prepared for {{t1.target.amount}} (required {{t1.required}} per month vs {{t1.meanSurplus}} surplus). Confirm or adjust it below."
        : "جهّزت الهدف بمبلغ {{t1.target.amount}} (المطلوب شهريا {{t1.required}} مقابل فائض {{t1.meanSurplus}}). تقدر تعدله وتأكده من الكارت تحت.";
    }
    return l === "en"
      ? "Goal prepared for {{t1.target.amount}}. Confirm it on the card below."
      : "جهّزت الهدف بمبلغ {{t1.target.amount}}. أكده من الكارت تحت.";
  },

  propose_fixed_item: (_r, l) =>
    l === "en"
      ? "Fixed cost prepared for {{t1.expected.amount}}. Confirm it on the card below."
      : "جهّزت المصروف الثابت بمبلغ {{t1.expected.amount}}. أكده من الكارت تحت.",

  propose_target: (r, l) => {
    if (r.targetAmount && typeof (r.targetAmount as { amount?: unknown }).amount === "number") {
      return l === "en"
        ? "Budget target prepared for {{t1.targetAmount.amount}}. Confirm it on the card below."
        : "جهّزت الحد بمبلغ {{t1.targetAmount.amount}}. أكده من الكارت تحت.";
    }
    return l === "en"
      ? "Bill review target prepared. Confirm it on the card below."
      : "جهّزت مراجعة الفاتورة. أكدها من الكارت تحت.";
  },

  propose_profile: (_r, l) =>
    l === "en"
      ? "Settings update prepared. Confirm it on the card below."
      : "جهّزت تعديل الإعدادات. أكده من الكارت تحت.",

  propose_entry_undo: (_r, l) =>
    l === "en"
      ? "Prepared deletion for the {{t1.amount}} entry. Confirm it on the card below."
      : "جهّزت حذف البند بمبلغ {{t1.amount}}. أكده من الكارت تحت.",

  propose_entry_edit: (_r, l) =>
    l === "en"
      ? "Prepared update for the entry to {{t1.amount}}. Confirm it on the card below."
      : "جهّزت تعديل البند إلى {{t1.amount}}. أكده من الكارت تحت.",

  propose_goal_drop: (_r, l) =>
    l === "en"
      ? "Prepared removal for the goal of {{t1.target.amount}}. Confirm it on the card below."
      : "جهّزت حذف الهدف بمبلغ {{t1.target.amount}}. أكده من الكارت تحت.",

  propose_fixed_item_drop: (_r, l) =>
    l === "en"
      ? "Prepared removal for the fixed bill of {{t1.expected.amount}}. Confirm it on the card below."
      : "جهّزت حذف المصروف الثابت بمبلغ {{t1.expected.amount}}. أكده من الكارت تحت.",

  propose_target_drop: (r, l) => {
    if (r.targetAmount && typeof (r.targetAmount as { amount?: unknown }).amount === "number") {
      return l === "en"
        ? "Prepared removal for the {{t1.targetAmount.amount}} target. Confirm it on the card below."
        : "جهّزت حذف الحد بمبلغ {{t1.targetAmount.amount}}. أكده من الكارت تحت.";
    }
    return l === "en"
      ? "Prepared removal for the budget target. Confirm it on the card below."
      : "جهّزت حذف الحد من الميزانية. أكده من الكارت تحت.";
  },

  propose_finding_action: (r, l) => {
    if (r.targetAmount && typeof (r.targetAmount as { amount?: unknown }).amount === "number") {
      return l === "en"
        ? "Prepared finding action with target {{t1.targetAmount.amount}}. Confirm it on the card below."
        : "جهّزت تنفيذ التوصية بحد {{t1.targetAmount.amount}}. أكدها من الكارت تحت.";
    }
    return l === "en"
      ? "Prepared finding action. Confirm it on the card below."
      : "جهّزت إجراء التوصية. أكده من الكارت تحت.";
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
