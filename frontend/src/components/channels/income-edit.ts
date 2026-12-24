import { addDays, cycleFor } from "@masroof/domain/cycle";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import type { CycleIncome, IncomeChange } from "@/store/income";

export type IncomeDraft = {
  effective: IncomeChange["effective"];
  amount: string;
  channelId: number | null;
  payDay: string;
};

export function incomeDraft(income: CycleIncome, effective: IncomeDraft["effective"]): IncomeDraft {
  const pending = income.pending;
  const current = income.delayedAmount ?? income.postedSalary;
  const amount = effective === "current" ? current : pending?.salary ?? income.salary;
  return {
    effective,
    amount: piastersToEgpText(amount) || "0",
    channelId: effective === "current" ? income.channelId : pending?.channelId ?? income.channelId,
    payDay: String(pending?.payDay ?? income.payDay),
  };
}

export function previewPayday(today: string, draft: IncomeDraft, income: CycleIncome) {
  const day = Number(draft.payDay);
  if (!/^\d{1,2}$/.test(draft.payDay) || day < 1 || day > 31) return null;
  if (day === (income.pending?.payDay ?? income.payDay)) return income.nextPayday;
  return addDays(cycleFor(today, day).end, 1);
}

export function incomeChange(income: CycleIncome, draft: IncomeDraft): IncomeChange | null {
  const salary = egpTextToPiasters(draft.amount);
  if (salary === null || salary > 2_147_483_647) return null;
  const previous = incomeDraft(income, draft.effective);
  const terms: { channelId?: number; salary?: number } = {};
  if (draft.channelId !== null && draft.channelId !== previous.channelId) terms.channelId = draft.channelId;
  if (salary !== egpTextToPiasters(previous.amount)) terms.salary = salary;
  if (draft.effective === "next") {
    const payDay = Number(draft.payDay);
    return { effective: "next", ...terms, ...(payDay !== Number(previous.payDay) && { payDay }) };
  }
  if (income.delayed) return { effective: "current", ...terms, delayed: false, salary };
  return { effective: "current", ...terms };
}
