import { formatMoney } from "@masroof/domain/money";
import type { Draft } from "../ai/postprocess";
import type { AgentAction } from "../ai/tools";
import type { DraftEditField } from "./drafts";
import type { ChannelChangePreview } from "../services/channel-change";

export type TelegramLocale = "ar" | "en";

export type TelegramCategoryLabel = { key: string; kind: string; nameAr?: string; nameEn?: string };

function formatChannelChange(preview: Pick<ChannelChangePreview, "before" | "after"> & Partial<Pick<ChannelChangePreview, "transferBefore" | "transferAfter">>, locale: TelegramLocale): string[] {
  const ar = locale === "ar";
  const describe = (snapshot: ChannelChangePreview["before"]) => [
    `${ar ? "قناة استقبال الدخل" : "Income receiving channel"} · ${snapshot.incomeReceivingChannel ?? "—"}`,
    ...snapshot.channels.map((channel) => `${channel.name} · ${formatMoney(channel.remaining, locale)}` +
      (channel.archived ? (ar ? " · مؤرشفة" : " · Archived") : "")),
    ...snapshot.splits.map((split) => {
      const destinations = split.destinations.map((destination) => {
        const share = destination.shareBasisPoints === undefined
          ? (destination.flatAmount === undefined ? "" : formatMoney(destination.flatAmount, locale))
          : `${destination.shareBasisPoints / 100}%`;
        return `${destination.name ?? "—"} ${share}`;
      });
      const rule = `${ar ? "توزيع الدخل" : "Income split"} · ${split.source ?? "—"} · ${destinations.join(" · ")}`;
      if (!split.allocation) return rule;
      const allocation = split.allocation;
      return [rule,
        `${ar ? "دخل المصدر" : "Source income"} ${formatMoney(allocation.sourceIncome, locale)} · ${ar ? "المتبقي بالمصدر" : "Source retained"} ${formatMoney(allocation.sourceRetained, locale)}`,
        ...allocation.destinations.map((destination) => `${destination.name ?? "—"} · ${ar ? "المطلوب" : "Requested"} ${formatMoney(destination.requested, locale)} · ${ar ? "المطبق" : "Applied"} ${formatMoney(destination.applied, locale)}`),
      ].join("\n");
    }),
  ].join("\n");
  const transfer = (value: NonNullable<ChannelChangePreview["transferBefore"]>) =>
    `${value.from} → ${value.to} · ${formatMoney(value.amount, locale)} · ${value.date}` +
      (value.note ? ` · ${value.note}` : "");
  return [
    ...(preview.transferBefore ? [`${ar ? "التحويل قبل" : "Transfer before"} · ${transfer(preview.transferBefore)}`] : []),
    ...(preview.transferAfter ? [`${ar ? "التحويل بعد" : "Transfer after"} · ${transfer(preview.transferAfter)}`] : []),
    ar ? "قبل" : "Before", describe(preview.before), ar ? "بعد" : "After", describe(preview.after),
  ];
}

const FIELD_LABELS: Record<DraftEditField, Record<TelegramLocale, string>> = {
  amount: { ar: "المبلغ", en: "amount" },
  type: { ar: "النوع", en: "type" },
  category: { ar: "التصنيف", en: "category" },
  date: { ar: "التاريخ", en: "date" },
  note: { ar: "الملاحظة", en: "note" },
};

const TARGET_KIND_LABELS: Record<"weekly_allowance" | "category_cap" | "goal_boost" | "bill_review", Record<TelegramLocale, string>> = {
  weekly_allowance: { ar: "مصروف أسبوعي", en: "Weekly allowance" },
  category_cap: { ar: "سقف تصنيف", en: "Category cap" },
  goal_boost: { ar: "دعم هدف", en: "Goal boost" },
  bill_review: { ar: "مراجعة فاتورة", en: "Bill review" },
};

const FINDING_ACTION_LABELS: Record<"accept" | "dismiss" | "snooze" | "not_helpful", Record<TelegramLocale, string>> = {
  accept: { ar: "قبول وتطبيق", en: "Accept" },
  dismiss: { ar: "تجاهل", en: "Dismiss" },
  snooze: { ar: "تأجيل", en: "Snooze" },
  not_helpful: { ar: "غير مفيدة", en: "Mark not helpful" },
};

export function categoryLabel(key: string | null | undefined, categories: readonly TelegramCategoryLabel[], locale: TelegramLocale): string {
  if (!key) return locale === "ar" ? "غير محدد" : "Uncategorized";
  const match = categories.find((c) => c.key === key);
  if (!match) return key;
  return locale === "ar" ? (match.nameAr ?? match.nameEn ?? key) : (match.nameEn ?? match.nameAr ?? key);
}

export function tgButtons(locale: TelegramLocale) {
  const ar = locale === "ar";
  return {
    confirm: ar ? "تأكيد" : "Confirm",
    edit: ar ? "تعديل" : "Edit",
    cancel: ar ? "إلغاء" : "Cancel",
    undo: ar ? "تراجع" : "Undo",
    unlink: ar ? "فصل الربط" : "Unlink",
    cancelEditing: ar ? "إلغاء التعديل" : "Cancel editing",
    amount: ar ? "المبلغ" : "Amount",
    type: ar ? "النوع" : "Type",
    category: ar ? "التصنيف" : "Category",
    date: ar ? "التاريخ" : "Date",
    note: ar ? "الملاحظة" : "Note",
    remove: ar ? "حذف" : "Remove",
    expense: ar ? "مصروف" : "Expense",
    income: ar ? "دخل" : "Income",
  };
}

export function formatDraftLine(
  index: number,
  draft: Draft,
  categories: readonly TelegramCategoryLabel[],
  locale: TelegramLocale,
): string {
  const typeLabel = draft.type === "income" ? (locale === "ar" ? "دخل" : "Income") : locale === "ar" ? "مصروف" : "Expense";
  const amount = formatMoney(draft.amount, locale);
  const cat = categoryLabel(draft.categoryKey, categories, locale);
  const label = draft.merchantNorm || draft.note || cat;
  return `${index + 1}. ${typeLabel} ${amount} — ${label} (${cat} · ${draft.date})`;
}

export function formatActionLine(
  index: number,
  action: AgentAction,
  categories: readonly TelegramCategoryLabel[],
  locale: TelegramLocale,
): string {
  const ar = locale === "ar";
  const n = index + 1;
  switch (action.kind) {
    case "change_spending_channels": {
      const labels: Record<typeof action.input.operation, Record<TelegramLocale, string>> = {
        transfer: { ar: "تحويل بين القنوات", en: "Transfer between channels" },
        edit_transfer: { ar: "تعديل تحويل", en: "Edit transfer" },
        delete_transfer: { ar: "حذف تحويل", en: "Delete transfer" },
        restore_transfer: { ar: "استعادة تحويل", en: "Restore transfer" },
        rename: { ar: "إعادة تسمية قناة", en: "Rename channel" },
        replace: { ar: "تعديل القنوات", en: "Manage channels" },
        setup: { ar: "إعداد القنوات", en: "Set up channels" },
        save_split: { ar: "تعديل توزيع الدخل", en: "Save income split" },
        delete_split: { ar: "حذف توزيع الدخل", en: "Delete income split" },
      };
      const p = action.preview;
      return [`${n}. ${labels[action.input.operation][locale]} · ${p.date}`,
        ...formatChannelChange(p, locale),
        ...p.otherCycles.flatMap((cycle) => [cycle.date, ...formatChannelChange(cycle, locale)])].join("\n");
    }
    case "create_gameya": {
      const p = action.preview.after;
      const money = (value: number) => formatMoney(value, locale);
      const frequency = p.frequency === "weekly" ? (ar ? "أسبوعي" : "Weekly") : (ar ? "شهري" : "Monthly");
      return [ar ? `${n}. إنشاء جمعية · ${p.name}` : `${n}. Create Game'ya · ${p.name}`,
        `${frequency} ${money(p.monthlyAmount)} · ${ar ? p.categoryNameAr : p.categoryNameEn}`,
        ar ? `${p.paymentCount} مساهمات · الإجمالي ${money(p.totalAmount)}` : `${p.paymentCount} contributions · Total ${money(p.totalAmount)}`,
        p.expectedGross === null ? (ar ? "القبض المتوقع غير محدد" : "Expected payout unspecified")
          : `${ar ? "القبض المتوقع" : "Expected payout"} ${money(p.expectedGross)}`,
        p.turnDate ? `${ar ? "موعد القبض" : "Payout date"} ${p.turnDate}` : "",
        ...p.rows.map((row) => `${row.dueDate} · ${money(row.plannedAmount)}`)].filter(Boolean).join("\n");
    }
    case "record_gameya_payout": {
      const p = action.preview;
      const money = (value: number) => formatMoney(value, locale);
      return [ar ? `${n}. تسجيل قبض جمعية · ${p.planName}` : `${n}. Record Game'ya payout · ${p.planName}`,
        `${money(p.amount)} · ${p.date} · ${p.channelName ?? (ar ? "بدون قناة" : "Unassigned")}`,
        p.withheldRowId === null ? "" : `${ar ? "المساهمة المستقطعة" : "Withheld contribution"} ${money(p.withheldAmount)} · ${p.withheldDueDate}`,
        ar ? `إجمالي المقبوض ${money(p.grossBefore)} ← ${money(p.grossAfter)}` : `Gross received ${money(p.grossBefore)} → ${money(p.grossAfter)}`,
        p.expectedGross === null ? "" : `${ar ? "المتوقع" : "Expected"} ${money(p.expectedGross)}`,
        p.receivedAfter ? (ar ? "يكتمل القبض" : "Payout complete") : ""].filter(Boolean).join("\n");
    }
    case "complete_gameya_payout": {
      const p = action.preview;
      const verb = action.input.action === "correct" ? (ar ? "تصحيح القبض المتوقع" : "Correct expected payout")
        : (ar ? "تأكيد اكتمال القبض" : "Confirm payout completion");
      return [`${n}. ${verb} · ${p.planName}`,
        `${ar ? "المقبوض" : "Received"} ${formatMoney(p.grossReceived, locale)}`,
        p.expectedGrossAfter === null ? "" : `${ar ? "المتوقع بعد التعديل" : "Expected after"} ${formatMoney(p.expectedGrossAfter, locale)}`,
        p.receivedAfter ? (ar ? "القبض مكتمل" : "Payout complete") : (ar ? "القبض غير مكتمل" : "Payout incomplete")].filter(Boolean).join("\n");
    }
    case "settle_installment_plan":
    case "cancel_installment_plan":
    case "restore_installment_plan": {
      const p = action.preview;
      const money = (value: number) => formatMoney(value, locale);
      const verb = action.kind === "settle_installment_plan" ? (ar ? "سداد الخطة بالكامل" : "Pay off installment plan")
        : action.kind === "cancel_installment_plan" ? (ar ? "إلغاء خطة الأقساط" : "Cancel installment plan")
        : (ar ? "استعادة خطة الأقساط" : "Restore installment plan");
      const details: string[] = [];
      if (action.kind === "settle_installment_plan") {
        details.push(ar ? `المبلغ ${money(action.input.amount)} · ${action.input.date} · التصنيف #${action.input.categoryId} · القناة ${action.input.spendingChannelId ?? "—"}`
          : `Amount ${money(action.input.amount)} · ${action.input.date} · Category #${action.input.categoryId} · Channel ${action.input.spendingChannelId ?? "—"}`);
      } else {
        details.push(ar ? `المتبقي ${money(action.preview.unpaidAmount)}` : `Unpaid ${money(action.preview.unpaidAmount)}`);
        if (action.kind === "cancel_installment_plan") {
          details.push(ar ? `المدفوع يبقى كما هو · ${action.preview.linkedPaymentCount} دفعات`
            : `Existing payments stay · ${action.preview.linkedPaymentCount} payments`);
          if (action.input.reason) details.push(ar ? `السبب: ${action.input.reason}` : `Reason: ${action.input.reason}`);
        } else {
          details.push(ar ? `المتأخر ${money(action.preview.overdueAmount)}` : `Overdue ${money(action.preview.overdueAmount)}`);
          if (action.preview.becomesCompleted) details.push(ar ? "تعود الخطة مكتملة" : "Plan returns as completed");
        }
      }
      const rows = action.kind === "settle_installment_plan" ? action.preview.allocations : action.preview.rows;
      return [`${n}. ${verb} · ${p.planName}`, ...details,
        ...rows.map((row) => `${row.dueDate} · ${money(row.unpaid)}`),
        ar ? `المحجوز ${money(p.reserveBefore)} ← ${money(p.reserveAfter)}` : `Reserved ${money(p.reserveBefore)} → ${money(p.reserveAfter)}`,
        ar ? `المتاح للإنفاق ${money(p.safeToSpendBefore.available)} ← ${money(p.safeToSpendAfter.available)} · الآمن يوميًا ${money(p.safeToSpendBefore.safePerDay)} ← ${money(p.safeToSpendAfter.safePerDay)}`
          : `Available to spend ${money(p.safeToSpendBefore.available)} → ${money(p.safeToSpendAfter.available)} · Safe per day ${money(p.safeToSpendBefore.safePerDay)} → ${money(p.safeToSpendAfter.safePerDay)}`,
      ].join("\n");
    }
    case "pay_installment":
    case "link_installment_expense": {
      const p = action.preview;
      const money = (value: number) => formatMoney(value, locale);
      const status = p.rowStatusAfter === "settled" ? (ar ? "مسدد" : "settled")
        : p.rowStatusAfter === "partially_paid" ? (ar ? "مسدد جزئيًا" : "partially paid") : (ar ? "غير مسدد" : "unpaid");
      const verb = action.kind === "pay_installment" ? (ar ? "سداد قسط" : "Pay installment") : (ar ? "ربط مصروف بقسط" : "Link expense to installment");
      const detail = action.kind === "pay_installment"
        ? `${(ar ? action.categoryNameAr : action.categoryNameEn) ?? action.input.categoryId} · ${action.channelName ?? action.input.spendingChannelId ?? (ar ? "القناة الافتراضية" : "Default channel")}`
        : `#${action.input.transactionId} · ${(ar ? action.categoryNameAr : action.categoryNameEn) ?? action.preview.expense.categoryId} · ${action.channelName ?? action.preview.expense.spendingChannelId ?? (ar ? "بدون قناة" : "Unassigned")} · ${ar ? "القناة لا تُخصم مرة أخرى" : "Channel is not charged again"}`;
      return [`${n}. ${verb} · ${p.planName}`, `${money(p.amount)} · ${p.date} · ${detail}`,
        ar ? `الاستحقاق ${p.dueDate} · المتبقي للقسط ${money(p.unpaidBefore)} ← ${money(p.unpaidAfter)} (${status})`
          : `Due ${p.dueDate} · Row remaining ${money(p.unpaidBefore)} → ${money(p.unpaidAfter)} (${status})`,
        ar ? `المتبقي للخطة ${money(p.remainingAmountBefore)} ← ${money(p.remainingAmountAfter)} · المحجوز ${money(p.reserveBefore)} ← ${money(p.reserveAfter)}`
          : `Plan remaining ${money(p.remainingAmountBefore)} → ${money(p.remainingAmountAfter)} · Reserved ${money(p.reserveBefore)} → ${money(p.reserveAfter)}`,
        ar ? `المتاح للإنفاق ${money(p.safeToSpendBefore.available)} ← ${money(p.safeToSpendAfter.available)} · الآمن يوميًا ${money(p.safeToSpendBefore.safePerDay)} ← ${money(p.safeToSpendAfter.safePerDay)}`
          : `Available to spend ${money(p.safeToSpendBefore.available)} → ${money(p.safeToSpendAfter.available)} · Safe per day ${money(p.safeToSpendBefore.safePerDay)} → ${money(p.safeToSpendAfter.safePerDay)}`,
      ].join("\n");
    }
    case "create_installment_plan":
    case "update_installment_plan": {
      const { before, after } = action.preview;
      const verb = action.kind === "create_installment_plan"
        ? (ar ? "إنشاء خطة أقساط" : "Create installment plan")
        : (ar ? "تعديل خطة أقساط" : "Update installment plan");
      const describe = (plan: typeof after) => {
        const category = ar ? plan.categoryNameAr : plan.categoryNameEn;
        const rows = plan.rows.map((row) => `${row.dueDate} · ${formatMoney(row.plannedAmount, locale)}` +
          (row.paidAmount ? (ar ? ` (مدفوع ${formatMoney(row.paidAmount, locale)})` : ` (paid ${formatMoney(row.paidAmount, locale)})`) : ""));
        const facts = [
          ar ? `يوم القسط المعتاد: ${plan.anchorDay}` : `Schedule day: ${plan.anchorDay}`,
          plan.provider && (ar ? `المزود: ${plan.provider}` : `Provider: ${plan.provider}`),
          plan.purchaseDate && (ar ? `تاريخ الشراء: ${plan.purchaseDate}` : `Purchase date: ${plan.purchaseDate}`),
          plan.cashPrice !== null && (ar ? `السعر النقدي: ${formatMoney(plan.cashPrice, locale)}` : `Cash price: ${formatMoney(plan.cashPrice, locale)}`),
          plan.financedAmount !== null && (ar ? `المبلغ الممول: ${formatMoney(plan.financedAmount, locale)}` : `Financed: ${formatMoney(plan.financedAmount, locale)}`),
          plan.downPaymentAmount !== null && (ar ? `المقدم: ${formatMoney(plan.downPaymentAmount, locale)}` : `Down payment: ${formatMoney(plan.downPaymentAmount, locale)}`),
          plan.downPaymentDate && (ar ? `تاريخ المقدم: ${plan.downPaymentDate}` : `Down payment date: ${plan.downPaymentDate}`),
          plan.priorCount !== null && (ar ? `أقساط سابقة: ${plan.priorCount}` : `Prior payments: ${plan.priorCount}`),
          plan.priorAmount !== null && (ar ? `المبلغ السابق: ${formatMoney(plan.priorAmount, locale)}` : `Prior amount: ${formatMoney(plan.priorAmount, locale)}`),
          plan.priorLastPaidDate && (ar ? `آخر سداد: ${plan.priorLastPaidDate}` : `Last paid: ${plan.priorLastPaidDate}`),
          plan.notes && (ar ? `ملاحظات: ${plan.notes}` : `Notes: ${plan.notes}`),
        ].filter(Boolean);
        return [`${plan.name} · ${category}`, ar
          ? `القسط الشهري ${formatMoney(plan.monthlyAmount, locale)} · ${plan.paymentCount} أقساط · الإجمالي ${formatMoney(plan.totalAmount, locale)} · الاستحقاق التالي ${plan.nextDueDate}`
          : `Monthly ${formatMoney(plan.monthlyAmount, locale)} · ${plan.paymentCount} payments · Total ${formatMoney(plan.totalAmount, locale)} · Next due ${plan.nextDueDate}`,
          ...facts, ...rows].join("\n");
      };
      return [`${n}. ${verb}`, ...(before ? [ar ? "قبل" : "Before", describe(before)] : []),
        ...(before ? [ar ? "بعد" : "After"] : []), describe(after)].join("\n");
    }
    case "create_debt": {
      const due = action.repayByDate ? (ar ? ` (حتى ${action.repayByDate})` : ` (due ${action.repayByDate})`) : "";
      const note = action.notes ? (ar ? ` · ملاحظة: ${action.notes}` : ` · Note: ${action.notes}`) : "";
      return ar
        ? `${n}. تسجيل دين "${action.name}" بقيمة ${formatMoney(action.originalAmount, locale)}${due}${note}`
        : `${n}. Record debt "${action.name}" for ${formatMoney(action.originalAmount, locale)}${due}${note}`;
    }
    case "pay_debt": {
      const category = (ar ? action.categoryNameAr : action.categoryNameEn) || String(action.categoryId);
      const channel = action.channelName || (action.spendingChannelId === null ? "—" : String(action.spendingChannelId));
      const remaining = formatMoney(action.remainingBefore - action.amount, locale);
      const before = formatMoney(action.safeToSpendBefore.available, locale);
      const after = formatMoney(action.safeToSpendAfter.available, locale);
      const dayBefore = formatMoney(action.safeToSpendBefore.safePerDay, locale);
      const dayAfter = formatMoney(action.safeToSpendAfter.safePerDay, locale);
      return ar
        ? `${n}. سداد ${formatMoney(action.amount, locale)} من دين "${action.debtName}" بتاريخ ${action.date} (المتبقي بعد السداد ${remaining}، التصنيف ${category}، القناة ${channel}) · المتاح للإنفاق ${before} ← ${after} · الآمن يوميًا ${dayBefore} ← ${dayAfter}`
        : `${n}. Pay ${formatMoney(action.amount, locale)} on debt "${action.debtName}" on ${action.date} (remaining ${remaining}, category ${category}, channel ${channel}) · Available to spend ${before} → ${after} · Safe per day ${dayBefore} → ${dayAfter}`;
    }
    case "memory_save":
      return ar ? `${n}. حفظ تفضيل: ${action.text}` : `${n}. Remember preference: ${action.text}`;
    case "memory_update":
      return ar ? `${n}. تعديل الذاكرة: ${action.oldText} ← ${action.text}` : `${n}. Edit memory: ${action.oldText} → ${action.text}`;
    case "memory_delete":
      return ar ? `${n}. نسيان: ${action.text}` : `${n}. Forget: ${action.text}`;
    case "memory_clear":
      return ar ? `${n}. مسح كل الذكريات (${action.count})` : `${n}. Clear all memories (${action.count})`;
    case "create_goal": {
      const target = formatMoney(action.target, locale);
      const saved = formatMoney(action.saved, locale);
      const monthly = action.monthlyContribution > 0 ? ` (${ar ? "شهريًا" : "monthly"} ${formatMoney(action.monthlyContribution, locale)})` : "";
      return ar
        ? `${n}. إنشاء هدف "${action.name}": ${target} قبل ${action.deadline} · المدخر ${saved}${monthly}`
        : `${n}. Create goal "${action.name}": ${target} by ${action.deadline} · Saved ${saved}${monthly}`;
    }
    case "update_goal": {
      const target = formatMoney(action.target, locale);
      const deadline = action.deadline ? (ar ? ` قبل ${action.deadline}` : ` by ${action.deadline}`) : "";
      return ar
        ? `${n}. تعديل هدف "${action.name}": ${target}${deadline}`
        : `${n}. Update goal "${action.name}": ${target}${deadline}`;
    }
    case "delete_goal":
      return ar
        ? `${n}. حذف هدف "${action.name}" (${formatMoney(action.target, locale)})`
        : `${n}. Delete goal "${action.name}" (${formatMoney(action.target, locale)})`;
    case "upsert_fixed_item": {
      const cat = categoryLabel(action.categoryKey, categories, locale);
      const verb = action.fixedItemId !== undefined ? (ar ? "تعديل التزام ثابت" : "Update fixed bill") : ar ? "إضافة التزام ثابت" : "Add fixed bill";
      return `${n}. ${verb} "${action.name}": ${formatMoney(action.expected, locale)} (${cat})`;
    }
    case "delete_fixed_item":
      return ar
        ? `${n}. حذف التزام ثابت "${action.name}" (${formatMoney(action.expected, locale)})`
        : `${n}. Delete fixed bill "${action.name}" (${formatMoney(action.expected, locale)})`;
    case "create_target": {
      const kind = TARGET_KIND_LABELS[action.targetKind][locale];
      const cat = action.categoryKey ? ` (${categoryLabel(action.categoryKey, categories, locale)})` : "";
      const amt = action.amount !== null ? `: ${formatMoney(action.amount, locale)}` : "";
      return ar ? `${n}. تحديد هدف ميزانية — ${kind}${cat}${amt}` : `${n}. Set budget target — ${kind}${cat}${amt}`;
    }
    case "delete_target": {
      const kind = TARGET_KIND_LABELS[action.targetKind][locale];
      const cat = action.categoryKey ? ` (${categoryLabel(action.categoryKey, categories, locale)})` : "";
      const amt = action.amount !== null ? `: ${formatMoney(action.amount, locale)}` : "";
      return ar ? `${n}. حذف هدف ميزانية — ${kind}${cat}${amt}` : `${n}. Delete budget target — ${kind}${cat}${amt}`;
    }
    case "update_profile": {
      const parts: string[] = [];
      if (action.name !== undefined) parts.push(ar ? `الاسم: ${action.name}` : `Name: ${action.name}`);
      if (action.salary !== undefined) parts.push(ar ? `الراتب: ${formatMoney(action.salary, locale)}` : `Salary: ${formatMoney(action.salary, locale)}`);
      if (action.payDay !== undefined) parts.push(ar ? `يوم القبض: ${action.payDay}` : `Pay day: ${action.payDay}`);
      if (action.language !== undefined) {
        const langName = action.language === "ar" ? (ar ? "العربية" : "Arabic") : ar ? "الإنجليزية" : "English";
        parts.push(ar ? `اللغة: ${langName}` : `Language: ${langName}`);
      }
      return ar ? `${n}. تحديث الملف الشخصي (${parts.join(" · ")})` : `${n}. Update profile (${parts.join(" · ")})`;
    }
    case "edit_entry": {
      const cat = categoryLabel(action.categoryKey, categories, locale);
      const type = action.type === "expense" ? (ar ? "مصروف" : "Expense") : (ar ? "دخل" : "Income");
      const merchant = action.merchantNorm !== action.previous?.merchantNorm
        ? ` · ${ar ? "التاجر" : "Merchant"} ${action.merchantNorm || (ar ? "بدون" : "none")}` : "";
      const note = action.previous && action.note !== action.previous.note ? ` · ${ar ? "تغيير الملاحظة" : "Note changed"}` : "";
      return ar
        ? `${n}. تعديل معاملة: ${type} · ${formatMoney(action.amount, locale)} (${cat} · ${action.date})${merchant}${note}`
        : `${n}. Edit record: ${type} · ${formatMoney(action.amount, locale)} (${cat} · ${action.date})${merchant}${note}`;
    }
    case "delete_entry": {
      const cat = action.categoryKey ? categoryLabel(action.categoryKey, categories, locale) : "";
      const label = action.merchantNorm || cat || (ar ? "معاملة" : "record");
      return ar
        ? `${n}. حذف معاملة: ${formatMoney(action.amount, locale)} — ${label} (${action.date})`
        : `${n}. Delete record: ${formatMoney(action.amount, locale)} — ${label} (${action.date})`;
    }
    case "finding_action": {
      const verb = FINDING_ACTION_LABELS[action.action][locale];
      const extra =
        action.action === "accept" && action.targetKind
          ? ` — ${TARGET_KIND_LABELS[action.targetKind][locale]}${action.amount != null ? ` (${formatMoney(action.amount, locale)})` : ""}`
          : "";
      return ar
        ? `${n}. ملاحظة المدرب (${action.subject}): ${verb}${extra}`
        : `${n}. Coach finding (${action.subject}): ${verb}${extra}`;
    }
  }
}

export const tgCopy = {
  help(locale: TelegramLocale): string {
    return locale === "ar"
      ? "الأوامر: /help، /new، /conversations، /settings، /unlink، /cancel. ابعت رسالة نصية أو فويس أو صورة فاتورة، ومفيش حاجة بتتحفظ غير لما تضغط تأكيد."
      : "Commands: /help, /new, /conversations, /settings, /unlink, /cancel. Send text, voice, or receipt photos. Nothing is saved until Confirm.";
  },

  helpBilingual(): string {
    return `${tgCopy.help("ar")}\n${tgCopy.help("en")}`;
  },

  settingsLink(origin: string, locale: TelegramLocale): string {
    if (locale === "ar") {
      return origin ? `افتح إعدادات مصروف من هنا: ${origin}/setup` : "افتح الإعدادات من تطبيق مصروف على الويب.";
    }
    return origin ? `Open Masroof settings: ${origin}/setup` : "Open Masroof settings in the web app.";
  },

  settingsLinkBilingual(origin: string): string {
    return `${tgCopy.settingsLink(origin, "ar")}\n${tgCopy.settingsLink(origin, "en")}`;
  },

  linkInstructions(origin: string): string {
    const ar = origin
      ? `اربط تيليجرام الأول من ${origin}/setup واضغط «ربط تيليجرام» عشان يطلعلك رابط التفعيل.`
      : "اربط المحادثة دي الأول من إعدادات مصروف على الويب باستخدام رابط الربط.";
    const en = origin
      ? `Open ${origin}/setup and tap Connect Telegram to get a one-time /start link.`
      : "Link this private chat from Masroof Settings first using a one-time /start link.";
    return `${ar}\n${en}\n\n${tgCopy.helpBilingual()}`;
  },

  invalidLinkCode(): string {
    return "رابط التفعيل غير صالح أو منتهي أو اتستخدم قبل كده. اعمل رابط جديد من إعدادات مصروف.\nThat link code is invalid, expired, or already used. Generate a new one in Masroof Settings.";
  },

  completeProfileFirst(): string {
    return "كمّل ملفك الشخصي في مصروف الأول وبعدين اعمل رابط ربط جديد.\nComplete your Masroof profile first, then generate a new link.";
  },

  linkConflict(): string {
    return "محادثة تيليجرام دي مربوطة بحساب مصروف تاني بالفعل.\nThis Telegram chat is already linked to another Masroof account.";
  },

  linkedSuccess(locale: TelegramLocale): string {
    return locale === "ar"
      ? `تم ربط تيليجرام بنجاح.\n${tgCopy.help("ar")}`
      : `Telegram linked.\n${tgCopy.help("en")}`;
  },

  alreadyLinked(locale: TelegramLocale): string {
    return locale === "ar"
      ? `تيليجرام مربوط بحسابك بالفعل.\n${tgCopy.help("ar")}`
      : `Telegram is linked.\n${tgCopy.help("en")}`;
  },

  unlinkPrompt(locale: TelegramLocale): string {
    return locale === "ar"
      ? "عايز تفصل ربط محادثة تيليجرام دي؟ معاملاتك وبياناتك المحفوظة في مصروف هتفضل زي ما هي."
      : "Unlink this Telegram chat? Saved records stay in Masroof.";
  },

  unlinkConfirmed(locale: TelegramLocale): string {
    return locale === "ar"
      ? "تم فصل ربط تيليجرام. بياناتك المحفوظة في مصروف زي ما هي."
      : "Telegram unlinked. Saved Masroof records are unchanged.";
  },

  unlinkCancelled(locale: TelegramLocale): string {
    return locale === "ar" ? "تم إلغاء فصل الربط." : "Unlink cancelled.";
  },

  draftCancelled(locale: TelegramLocale): string {
    return locale === "ar"
      ? "تم إلغاء المسودة والإجراءات المعلقة. بياناتك المحفوظة متغيرتش."
      : "Current pending draft and actions cancelled. Saved records are unchanged.";
  },

  draftCancelledBilingual(): string {
    return `${tgCopy.draftCancelled("ar")}\n${tgCopy.draftCancelled("en")}`;
  },

  unknownCommand(locale: TelegramLocale): string {
    return locale === "ar" ? `أمر غير معروف. ${tgCopy.help("ar")}` : `Unknown command. ${tgCopy.help("en")}`;
  },

  voiceEmpty(locale: TelegramLocale): string {
    return locale === "ar" ? "مقدرتش أسمع صوت واضح أفرّغه." : "I couldn't hear anything to transcribe.";
  },

  voiceUnavailable(locale: TelegramLocale): string {
    return locale === "ar" ? "تفريغ الصوت مش متاح حاليًا. مفيش حاجة اتحفظت." : "Voice transcription is unavailable. Nothing was saved.";
  },

  receiptLimit(max: number, locale: TelegramLocale): string {
    return locale === "ar"
      ? `الحد الأقصى ${max} صور إيصالات في الرسالة الواحدة.`
      : `A maximum of ${max} receipt images is allowed per message.`;
  },

  receiptUnavailable(locale: TelegramLocale): string {
    return locale === "ar" ? "رفع الإيصال مش متاح حاليًا. مفيش حاجة اتحفظت." : "Receipt upload is unavailable. Nothing was saved.";
  },

  receiptFallbackText(locale: TelegramLocale): string {
    return locale === "ar" ? "تم إرفاق صورة إيصال." : "Receipt photo attached.";
  },

  rateLimit(retryAfterSec: number, locale: TelegramLocale): string {
    return locale === "ar"
      ? `وصلت للحد المسموح حاليًا. جرّب تاني بعد ${retryAfterSec} ثانية.`
      : `Rate limit reached. Try again in ${retryAfterSec} seconds.`;
  },

  agentUnavailable(locale: TelegramLocale): string {
    return locale === "ar" ? "المساعد مش متاح حاليًا. رسالتك متحفظتش." : "The agent is unavailable. Your message was not saved.";
  },

  reviewHeading(locale: TelegramLocale): string {
    return locale === "ar" ? "راجع قبل الحفظ والتنفيذ:" : "Review before saving:";
  },

  draftsHeading(locale: TelegramLocale): string {
    return locale === "ar" ? "المعاملات المقترحة:" : "Draft records:";
  },

  actionsHeading(locale: TelegramLocale): string {
    return locale === "ar" ? "الإجراءات المقترحة:" : "Proposed actions:";
  },

  nothingToConfirm(locale: TelegramLocale): string {
    return locale === "ar" ? "مفيش مسودة أو إجراء معلق للتأكيد." : "No pending draft or action to confirm.";
  },

  savedSummary(savedCount: number, actionCount: number, locale: TelegramLocale): string {
    if (locale === "ar") {
      const parts: string[] = [];
      if (savedCount > 0) parts.push(`تم حفظ ${savedCount} ${savedCount === 1 ? "معاملة" : "معاملات"}`);
      if (actionCount > 0) parts.push(`تم تنفيذ ${actionCount} ${actionCount === 1 ? "إجراء" : "إجراءات"}`);
      return parts.length > 0 ? `${parts.join("، و")}.` : "تم الحفظ.";
    }
    const parts: string[] = [];
    if (savedCount > 0) parts.push(`Saved ${savedCount} record${savedCount === 1 ? "" : "s"}`);
    if (actionCount > 0) parts.push(`applied ${actionCount} action${actionCount === 1 ? "" : "s"}`);
    if (parts.length === 0) return "Saved.";
    const joined = parts.join(" and ");
    return `${joined.charAt(0).toUpperCase()}${joined.slice(1)}.`;
  },

  saveFailed(locale: TelegramLocale): string {
    return locale === "ar"
      ? "تعذر الحفظ أو التنفيذ. المسودة المعلقة لسه موجودة."
      : "Could not save. The pending draft is still available.";
  },

  noPendingDraft(locale: TelegramLocale): string {
    return locale === "ar" ? "مفيش مسودة أو إجراء معلق." : "No pending draft.";
  },

  nothingToUndo(locale: TelegramLocale): string {
    return locale === "ar" ? "مفيش حاجة تتراجع عنها." : "Nothing to undo.";
  },

  undoneSummary(removedCount: number, restoredCount: number, locale: TelegramLocale): string {
    if (locale === "ar") {
      if (removedCount > 0 && restoredCount > 0) return "تم التراجع: حذف المعاملات المحفوظة واسترجاع المحذوف.";
      if (restoredCount > 0) return "تم استرجاع المعاملة المحذوفة.";
      return "تم التراجع عن المعاملات المحفوظة.";
    }
    if (removedCount > 0 && restoredCount > 0) return "Undone: saved records removed and deleted records restored.";
    if (restoredCount > 0) return "Deleted records restored.";
    return "Saved records undone.";
  },

  noDraftsToEdit(locale: TelegramLocale): string {
    return locale === "ar" ? "مفيش معاملات مسودة للتعديل." : "No drafts to edit.";
  },

  chooseDraftPrompt(locale: TelegramLocale): string {
    return locale === "ar"
      ? "اختار المعاملة اللي عايز تعدلها، واضغط تأكيد لما تخلص."
      : "Choose a draft to edit, then tap Confirm when finished.";
  },

  draftNLabel(index: number, locale: TelegramLocale): string {
    return locale === "ar" ? `معاملة ${index + 1}` : `Draft ${index + 1}`;
  },

  chooseTypePrompt(index: number, locale: TelegramLocale): string {
    return locale === "ar" ? `اختار نوع المعاملة ${index + 1}:` : `Choose a type for draft ${index + 1}.`;
  },

  chooseCategoryPrompt(index: number, locale: TelegramLocale): string {
    return locale === "ar" ? `اختار تصنيف المعاملة ${index + 1}:` : `Choose a category for draft ${index + 1}.`;
  },

  sendFieldPrompt(index: number, field: DraftEditField, locale: TelegramLocale): string {
    const label = FIELD_LABELS[field][locale];
    return locale === "ar"
      ? `ابعت ${label} الجديد للمعاملة ${index + 1}:`
      : `Send the new ${label} for draft ${index + 1}.`;
  },

  invalidFieldPrompt(field: DraftEditField, locale: TelegramLocale): string {
    const label = FIELD_LABELS[field][locale];
    return locale === "ar"
      ? `قيمة ${label} غير صالحة. ابعت قيمة صحيحة أو /cancel.`
      : `Invalid ${label}. Send a valid value or /cancel.`;
  },

  invalidEdit(locale: TelegramLocale): string {
    return locale === "ar" ? "تعديل غير صالح. مفيش حاجة اتغيرت." : "Invalid edit. Nothing was changed.";
  },

  draftChanged(locale: TelegramLocale): string {
    return locale === "ar" ? "حالة المسودة اتغيرت. جرّب تاني." : "Draft changed. Please try again.";
  },

  allDraftsRemoved(locale: TelegramLocale): string {
    return locale === "ar"
      ? "تم حذف كل المسودات. التأكيد متعطل."
      : "All drafts removed. Confirm is disabled.";
  },
};
