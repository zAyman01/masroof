import { createHash } from "node:crypto";
import { addDays } from "@masroof/domain/cycle";
import type { Db } from "../db/client";
import { previewInstallmentPlanCreation, type InstallmentPlanSnapshot } from "./installment-plan-preview";
import {
  InstallmentNotFoundError, InstallmentValidationError, listDaftar, validateGameyaPayout,
  type CompletionInput, type GameyaInput, type PayoutInput,
} from "./installments";

export type GameyaCreationInput = GameyaInput;
export type GameyaPayoutInput = PayoutInput;
export type GameyaCompletionInput = CompletionInput;
export type GameyaCompletionPreview = {
  planId: number;
  planName: string;
  action: CompletionInput["action"];
  expectedGross: number | null;
  expectedGrossAfter: number | null;
  grossReceived: number;
  received: boolean;
  receivedAfter: boolean;
};
export type GameyaCreationPreview = {
  before: null;
  after: InstallmentPlanSnapshot & Pick<GameyaInput, "frequency" | "expectedGross" | "turnDate">;
};
export type GameyaPayoutPreview = {
  planId: number;
  planName: string;
  date: string;
  amount: number;
  withheldRowId: number | null;
  withheldAmount: number;
  spendingChannelId: number | null;
  expectedGross: number | null;
  grossBefore: number;
  grossAfter: number;
  receivedAfter: boolean;
  channelName: string | null;
  withheldDueDate: string | null;
};

export async function previewGameyaCreation(db: Db, userId: number, input: GameyaInput): Promise<GameyaCreationPreview> {
  if (!Number.isInteger(input.remainingCount) || input.remainingCount < 1 || input.remainingCount > 600 ||
      (input.expectedGross !== null && (!Number.isSafeInteger(input.expectedGross) || input.expectedGross <= 0))) {
    throw new InstallmentValidationError("invalid contribution schedule or expected payout");
  }
  const schedule = input.frequency === "weekly"
    ? Array.from({ length: input.remainingCount }, (_, i) => ({
        dueDate: addDays(input.nextDueDate, 7 * i), plannedAmount: input.regularAmount,
      }))
    : undefined;
  const preview = await previewInstallmentPlanCreation(db, userId, {
    name: input.name, categoryId: input.categoryId, nextDueDate: input.nextDueDate,
    monthlyAmount: input.regularAmount, paymentsRemaining: input.remainingCount, schedule,
  });
  return { before: null, after: { ...preview.after, frequency: input.frequency, expectedGross: input.expectedGross, turnDate: input.turnDate } };
}

export async function previewGameyaPayout(db: Db, userId: number, planId: number, input: PayoutInput, today: string): Promise<GameyaPayoutPreview> {
  const plan = (await listDaftar(db, userId, today)).plans.find((item) => item.id === planId && item.gameya);
  if (!plan?.gameya) throw new InstallmentNotFoundError();
  const circle = plan.gameya;
  const payouts = await db.listGameyaPayouts(userId);
  await validateGameyaPayout(db, userId, planId, today, input, circle, payouts);
  const grossAfter = circle.grossReceived + input.amount + input.withheldAmount;
  const channels = await db.listSpendingChannels(userId, true);
  return {
    planId, planName: plan.name, date: input.date, amount: input.amount,
    withheldRowId: input.withheldRowId, withheldAmount: input.withheldAmount,
    spendingChannelId: input.spendingChannelId, expectedGross: circle.expectedGross,
    grossBefore: circle.grossReceived, grossAfter,
    receivedAfter: circle.expectedGross !== null && grossAfter >= circle.expectedGross,
    channelName: channels.find((channel) => channel.id === input.spendingChannelId)?.kindName ?? null,
    withheldDueDate: plan.rows.find((row) => row.id === input.withheldRowId)?.dueDate ?? null,
  };
}

export async function previewGameyaCompletion(db: Db, userId: number, planId: number, input: CompletionInput, today: string): Promise<GameyaCompletionPreview> {
  const plan = (await listDaftar(db, userId, today)).plans.find((item) => item.id === planId && item.gameya);
  if (!plan?.gameya) throw new InstallmentNotFoundError();
  const { expectedGross, grossReceived, received } = plan.gameya;
  if (input.action === "correct") {
    if (!Number.isSafeInteger(input.expectedGross) || input.expectedGross <= 0 || input.expectedGross < grossReceived) {
      throw new InstallmentValidationError("expected payout is below receipts or invalid");
    }
  } else if (grossReceived === 0 || (input.action === "complete") !== (expectedGross === null)) {
    throw new InstallmentValidationError("confirm the recorded receipts first");
  }
  const expectedGrossAfter = input.action === "correct" ? input.expectedGross : expectedGross;
  return { planId, planName: plan.name, action: input.action, expectedGross, expectedGrossAfter, grossReceived, received,
    receivedAfter: input.action !== "correct" || (expectedGrossAfter !== null && grossReceived >= expectedGrossAfter) };
}

export function gameyaToken(userId: number, kind: string, planId: number | null, input: unknown, preview: GameyaCreationPreview | GameyaPayoutPreview | GameyaCompletionPreview): string {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
    }
    return value;
  };
  return createHash("sha256").update(JSON.stringify(canonical([kind, userId, planId, input, preview]))).digest("hex");
}
