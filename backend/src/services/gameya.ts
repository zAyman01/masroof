import type { Db } from "../db/client";
import { addDays } from "@masroof/domain/cycle";
import type { Gameya, GameyaPayout } from "../db/types";
import { isRealDate } from "../lib/today";
import {
  assertNonNegativeCycles,
  assertChannelCanReceiveNewRecord,
  runChannelLedgerTransaction,
} from "./channel-ledger";
import { getInstallmentPlan } from "../db/repo";
import { InstallmentConflictError, InstallmentNotFoundError, InstallmentValidationError } from "./installment-errors";
import type { DaftarView, InstallmentPlanView, NewInstallmentPlanInput } from "./installment-types";
import { loadPlanState } from "./installment-payment";

export function gameyaProgress(circle: Gameya, payouts: GameyaPayout[]) {
  const grossReceived = payouts.reduce((sum, item) => sum + item.amount + item.withheldAmount, 0);
  const received = circle.completedGross !== null || (circle.expectedGross !== null && grossReceived >= circle.expectedGross);
  return { ...circle, payouts, grossReceived, received };
}

export type GameyaInput = Pick<Gameya, "requestId" | "frequency" | "expectedGross" | "turnDate"> & {
  name: string;
  categoryId?: number;
  regularAmount: number;
  nextDueDate: string;
  remainingCount: number;
};

export async function requireOrdinaryPlan(db: Db, userId: number, planId: number) {
  if ((await db.listGameyas(userId)).some((item) => item.planId === planId)) {
    throw new InstallmentValidationError("use contribution and payout actions for a savings circle");
  }
}

export type PayoutInput = Omit<GameyaPayout, "id" | "planId">;
export type CompletionInput = { action: "accept" | "complete" } | { action: "correct"; expectedGross: number };

export async function validateGameyaPayout(db: Db, userId: number, planId: number, today: string, input: PayoutInput, circle: Gameya, payouts: GameyaPayout[]) {
  if (!isRealDate(input.date) || !Number.isSafeInteger(input.amount) || input.amount <= 0 ||
      !Number.isSafeInteger(input.withheldAmount) || input.withheldAmount < 0) {
    throw new InstallmentValidationError("invalid payout date or amount");
  }
  const { grossReceived, received } = gameyaProgress(circle, payouts.filter((item) => item.planId === planId));
  if (received || input.date > today) throw new InstallmentValidationError("payout already completed or dated in the future");
  const gross = grossReceived + input.amount + input.withheldAmount;
  if (!Number.isSafeInteger(gross) || (circle.expectedGross !== null && gross > circle.expectedGross)) {
    throw new InstallmentValidationError("correct the expected payout before recording more");
  }
  if (input.spendingChannelId !== null) await assertChannelCanReceiveNewRecord(db, userId, input.spendingChannelId);
  if (input.withheldRowId !== null) {
    const plan = await getInstallmentPlan(db, userId, planId);
    if (!plan) throw new InstallmentNotFoundError();
    const { unpaid } = await loadPlanState(db, userId, plan, input.withheldRowId);
    if (input.withheldAmount <= 0 || input.withheldAmount !== unpaid || payouts.some((item) => item.withheldRowId === input.withheldRowId)) {
      throw new InstallmentValidationError("withhold one unpaid contribution exactly once");
    }
  } else if (input.withheldAmount !== 0) {
    throw new InstallmentValidationError("select the contribution withheld");
  }
}

type GameyaPlans = {
  listDaftar(db: Db, userId: number, today: string): Promise<Pick<DaftarView, "plans">>;
  savePlan(tx: Db, userId: number, today: string, input: NewInstallmentPlanInput): Promise<InstallmentPlanView>;
};

export function createGameyaService({ listDaftar, savePlan }: GameyaPlans) {
  async function circleView(db: Db, userId: number, planId: number, today: string) {
    const view = (await listDaftar(db, userId, today)).plans.find((plan) => plan.id === planId);
    if (!view?.gameya) throw new InstallmentNotFoundError();
    return view;
  }

  async function createGameya(db: Db, userId: number, today: string, input: GameyaInput, review?: (tx: Db) => Promise<void>) {
    return runChannelLedgerTransaction(db, userId, async (tx) => {
      const existing = (await tx.listGameyas(userId)).find((item) => item.requestId === input.requestId);
      if (existing) {
        const view = await circleView(tx, userId, existing.planId, today);
        if (view.name !== input.name || view.monthlyAmount !== input.regularAmount || view.totalCount !== input.remainingCount ||
            view.rows[0]?.dueDate !== input.nextDueDate || existing.frequency !== input.frequency ||
            existing.turnDate !== input.turnDate || existing.expectedGross !== input.expectedGross ||
            (input.categoryId !== undefined && view.categoryId !== input.categoryId)) {
          throw new InstallmentConflictError("participation request already used");
        }
        return view;
      }
      await review?.(tx);
      const schedule = input.frequency === "weekly"
        ? Array.from({ length: input.remainingCount }, (_, i) => ({
            dueDate: addDays(input.nextDueDate, 7 * i),
            plannedAmount: input.regularAmount,
          }))
        : undefined;
      const plan = await savePlan(tx, userId, today, {
        name: input.name,
        categoryId: input.categoryId,
        nextDueDate: input.nextDueDate,
        monthlyAmount: input.regularAmount,
        paymentsRemaining: input.remainingCount,
        schedule,
      });
      const circle: Gameya = {
        planId: plan.id,
        frequency: input.frequency,
        expectedGross: input.expectedGross,
        turnDate: input.turnDate,
        completedGross: null,
        requestId: input.requestId,
      };
      await tx.insertGameya(userId, circle);
      return { ...plan, gameya: gameyaProgress(circle, []) };
    });
  }

  async function saveGameyaPayout(db: Db, userId: number, planId: number, today: string, input: PayoutInput | CompletionInput, review?: (tx: Db) => Promise<void>) {
    return runChannelLedgerTransaction(db, userId, async (tx) => {
      const circle = (await tx.listGameyas(userId)).find((item) => item.planId === planId);
      if (!circle) throw new InstallmentNotFoundError();
      const payouts = await tx.listGameyaPayouts(userId);
      const { grossReceived, received } = gameyaProgress(circle, payouts.filter((item) => item.planId === planId));
      if ("action" in input) {
        await review?.(tx);
        if (input.action === "correct") {
          if (input.expectedGross < grossReceived) throw new InstallmentValidationError("expected payout is below receipts");
          await tx.updateGameya(userId, planId, { expectedGross: input.expectedGross, completedGross: null });
        } else {
          if (grossReceived === 0 || (input.action === "complete") !== (circle.expectedGross === null)) {
            throw new InstallmentValidationError("confirm the recorded receipts first");
          }
          if (!received) await tx.updateGameya(userId, planId, { completedGross: grossReceived });
        }
      } else {
        const replay = payouts.find((item) => item.requestId === input.requestId);
        if (replay) {
          if (replay.planId !== planId || replay.amount !== input.amount || replay.date !== input.date ||
              replay.spendingChannelId !== input.spendingChannelId || replay.withheldRowId !== input.withheldRowId ||
              replay.withheldAmount !== input.withheldAmount) {
            throw new InstallmentConflictError("payout request already used");
          }
          return circleView(tx, userId, planId, today);
        }
        await review?.(tx);
        await validateGameyaPayout(tx, userId, planId, today, input, circle, payouts);
        await tx.insertGameyaPayout(userId, { ...input, planId });
        await assertNonNegativeCycles(tx, userId, [input.date], today);
      }
      return circleView(tx, userId, planId, today);
    });
  }

  return { circleView, createGameya, saveGameyaPayout };
}
