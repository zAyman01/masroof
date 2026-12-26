import type { Category, Piasters } from "@masroof/domain/types";
import { installmentRowStatus } from "@masroof/domain/installments";
import type { Db } from "../db/client";
import type { ScheduledInstallment } from "../db/repo";
import { getCategories } from "../db/categories";
import type { InstallmentPlanView, InstallmentRowView } from "./installment-types";
import { InstallmentValidationError } from "./installment-errors";

const MAX_REASON = 300;

export function rowViews(rows: ScheduledInstallment[], paid: Map<number, Piasters>): InstallmentRowView[] {
  return rows.map((row) => ({
    id: row.id,
    sequence: row.sequence,
    dueDate: row.dueDate,
    plannedAmount: row.plannedAmount,
    paidAmount: paid.get(row.id) ?? 0,
    status: installmentRowStatus(row.plannedAmount, paid.get(row.id) ?? 0),
    voided: row.voidedAt !== null,
  }));
}

export function sortPlans(plans: InstallmentPlanView[]): InstallmentPlanView[] {
  return [...plans].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    const aDue = a.nextDue?.dueDate ?? "9999-12-31";
    const bDue = b.nextDue?.dueDate ?? "9999-12-31";
    return aDue.localeCompare(bDue) || a.id - b.id;
  });
}

export function cancellationReason(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed.length > MAX_REASON) throw new InstallmentValidationError("this reason is too long");
  return trimmed;
}

/** The categories and the channels a linked expense is shown with. */
export type LedgerLookups = {
  categoryById: Map<number, Category>;
  channelNameById: Map<number, string>;
};

/** The user's categories and channels, so an expense can be named in the picker and the plan list. */
export async function ledgerLookups(db: Db, userId: number): Promise<LedgerLookups> {
  const [categories, channels] = await Promise.all([
    getCategories(db, userId),
    db.listSpendingChannels(userId, true),
  ]);
  return {
    categoryById: new Map(categories.map((category) => [category.id, category])),
    channelNameById: new Map(channels.map((channel) => [channel.id, channel.kindName])),
  };
}
