import { createPersonalDebt, payPersonalDebt } from "./debts";
import { patchProfile } from "./plan-business";
import { profilePatchSchema } from "./business-input";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { createGameya, saveGameyaPayout, createInstallmentPlan, updateInstallmentPlan, InstallmentConflictError, payInstallment, linkInstallmentExpense, previewInstallmentPayment, previewInstallmentExpenseLink,
  settleInstallmentPlan, cancelInstallmentPlan, restoreInstallmentPlan, previewInstallmentSettlement, previewInstallmentCancellation, previewInstallmentRestore } from "./installments";
import { installmentPaymentToken, installmentPlanLifecycleToken } from "./assistant-installment-preview";
import { installmentPlanToken, previewInstallmentPlanCreation, previewInstallmentPlanUpdate } from "./installment-plan-preview";
import { gameyaToken, previewGameyaCreation, previewGameyaPayout, previewGameyaCompletion } from "./gameya-preview";
import { runChannelLedgerTransaction } from "./channel-ledger";
import { channelChangeToken, executeChannelChange } from "./channel-change";
import { ChannelLedgerConflict } from "./channel-ledger";
import type { AgentAction } from "@/ai/tools";
import type { PlanAction } from "./plan-action-schema";
import { executePlanAction, piastersToEgpString } from "./plan-actions";
import type { Db } from "@/db/client";
import { todayCairo } from "@/lib/today";
import { getTxn } from "@/db/repo";
import { getCategories } from "@/db/categories";
import { applyEntryEdit, EntryNotFound } from "./entry-edit";
import { deleteChannelAwareTxn } from "./channel-ledger";
import { memoryText, saveAssistantMemory } from "@/personal-memory/service";

export { piastersToEgpString } from "./plan-actions";
const PLAN_ACTION_KINDS = new Set<AgentAction["kind"]>(["create_goal", "update_goal", "delete_goal", "upsert_fixed_item", "delete_fixed_item", "create_target", "delete_target", "finding_action"]);
function isPlanAction(action: AgentAction): action is PlanAction {
  return PLAN_ACTION_KINDS.has(action.kind);
}

export type ExecutedActionResult = {
  kind: AgentAction["kind"];
  deletedEntryId?: number;
  languageChangedTo?: "ar" | "en";
};

/**
 * Executes a single confirmed `AgentAction` through the same backend route handlers used by the
 * web UI, keeping validation, merchant memory, and business rules identical across channels.
 */
export async function executeAgentAction(db: Db, userId: number, action: AgentAction, now: Date, creationKey?: string): Promise<ExecutedActionResult> {
  const today = () => todayCairo(now);
  if (isPlanAction(action)) return executePlanAction(db, userId, action, now, creationKey);

  switch (action.kind) {
    case "change_spending_channels": {
      if (channelChangeToken(userId, action.input, action.preview) !== action.previewToken) {
        throw new ChannelLedgerConflict("stale_record", "channel preview changed. Review a new preview.");
      }
      await executeChannelChange(db, userId, action.input, action.previewToken, today());
      return { kind: action.kind };
    }
    case "create_gameya": {
      await createGameya(db, userId, today(), action.input, async (tx) => {
        const preview = await previewGameyaCreation(tx, userId, action.input);
        if (!isDeepStrictEqual(preview, action.preview) ||
          gameyaToken(userId, action.kind, null, action.input, preview) !== action.previewToken) throw new InstallmentConflictError();
      });
      return { kind: action.kind };
    }
    case "record_gameya_payout": {
      await saveGameyaPayout(db, userId, action.planId, today(), action.input, async (tx) => {
        const preview = await previewGameyaPayout(tx, userId, action.planId, action.input, today());
        if (!isDeepStrictEqual(preview, action.preview) ||
          gameyaToken(userId, action.kind, action.planId, action.input, preview) !== action.previewToken) throw new InstallmentConflictError();
      });
      return { kind: action.kind };
    }
    case "complete_gameya_payout": {
      await saveGameyaPayout(db, userId, action.planId, today(), action.input, async (tx) => {
        const preview = await previewGameyaCompletion(tx, userId, action.planId, action.input, today());
        if (!isDeepStrictEqual(preview, action.preview) ||
          gameyaToken(userId, action.kind, action.planId, action.input, preview) !== action.previewToken) throw new InstallmentConflictError();
      });
      return { kind: action.kind };
    }
    case "settle_installment_plan": {
      const batchId = createHash("sha256").update(creationKey ?? JSON.stringify([userId, action])).digest("hex");
      await settleInstallmentPlan(db, userId, action.planId, { ...action.input, batchId }, today(), async (tx) => {
        const preview = await previewInstallmentSettlement(tx, userId, action.planId, action.input, today());
        if (!isDeepStrictEqual(preview, action.preview) ||
          installmentPlanLifecycleToken(userId, action.kind, action.planId, action.input, preview) !== action.previewToken) {
          throw new InstallmentConflictError();
        }
      });
      return { kind: action.kind };
    }
    case "cancel_installment_plan": {
      await cancelInstallmentPlan(db, userId, action.planId, action.input, today(), async (tx) => {
        const preview = await previewInstallmentCancellation(tx, userId, action.planId, today());
        if (!isDeepStrictEqual(preview, action.preview) ||
          installmentPlanLifecycleToken(userId, action.kind, action.planId, action.input, preview) !== action.previewToken) {
          throw new InstallmentConflictError();
        }
      });
      return { kind: action.kind };
    }
    case "restore_installment_plan": {
      await restoreInstallmentPlan(db, userId, action.planId, today(), async (tx) => {
        const preview = await previewInstallmentRestore(tx, userId, action.planId, today());
        if (!isDeepStrictEqual(preview, action.preview) ||
          installmentPlanLifecycleToken(userId, action.kind, action.planId, null, preview) !== action.previewToken) {
          throw new InstallmentConflictError();
        }
      });
      return { kind: action.kind };
    }
    case "pay_installment": {
      const batchId = createHash("sha256").update(creationKey ?? JSON.stringify([userId, action])).digest("hex");
      await payInstallment(db, userId, action.planId, { ...action.input, batchId }, today(), async (tx) => {
        const preview = await previewInstallmentPayment(tx, userId, action.planId, action.input, today());
        if (!isDeepStrictEqual(preview, action.preview) || installmentPaymentToken(userId, preview, action.input) !== action.previewToken) {
          throw new InstallmentConflictError();
        }
      });
      return { kind: action.kind };
    }
    case "link_installment_expense": {
      await linkInstallmentExpense(db, userId, action.planId, action.input, async (tx) => {
        const preview = await previewInstallmentExpenseLink(tx, userId, action.planId, action.input, today());
        if (!isDeepStrictEqual(preview, action.preview) || installmentPaymentToken(userId, preview, action.input) !== action.previewToken) {
          throw new InstallmentConflictError();
        }
      });
      return { kind: action.kind };
    }
    case "create_installment_plan": {
      await runChannelLedgerTransaction(db, userId, async (tx) => {
        const preview = await previewInstallmentPlanCreation(tx, userId, action.input);
        if (!isDeepStrictEqual(preview, action.preview)) throw new InstallmentConflictError();
        await createInstallmentPlan(tx, userId, today(), action.input);
      });
      return { kind: action.kind };
    }
    case "update_installment_plan": {
      await updateInstallmentPlan(db, userId, action.planId, action.input, today(), async (tx) => {
        const preview = await previewInstallmentPlanUpdate(tx, userId, action.planId, action.input, today());
        if (!isDeepStrictEqual(preview, action.preview) ||
          installmentPlanToken(userId, action.planId, action.input, preview) !== action.previewToken) {
          throw new InstallmentConflictError();
        }
      });
      return { kind: action.kind };
    }
    case "create_debt": {
      await createPersonalDebt(db, userId, action);
      return { kind: action.kind };
    }
    case "pay_debt": {
      await payPersonalDebt(db, userId, action.debtId, {
        amount: action.amount, date: action.date, categoryId: action.categoryId,
        spendingChannelId: action.spendingChannelId, batchId: creationKey ?? `assistant:${createHash("sha256").update(JSON.stringify([userId, action])).digest("hex")}`,
      }, today(), { debtName: action.debtName, remainingBefore: action.remainingBefore, previewToken: action.previewToken, safeToSpendBefore: action.safeToSpendBefore, safeToSpendAfter: action.safeToSpendAfter });
      return { kind: action.kind };
    }
    case "memory_save": {
      const saved = await saveAssistantMemory(db, userId, {
        text: action.text, source: "inferred", conversationIds: action.conversationId ? [action.conversationId] : [],
      });
      if (!saved) throw new Error("Personal memory is paused");
      return { kind: action.kind };
    }
    case "memory_update":
    case "memory_delete":
    case "memory_clear": {
      await db.transaction(async (tx) => {
        const { memories } = await tx.personalMemoryStore.list(userId);
        if (action.kind === "memory_clear") {
          const ids = new Set(action.memoryIds);
          if (ids.size !== memories.length || memories.some((m) => !ids.has(m.id))) throw new Error("Memories changed; review again");
          for (const id of ids) await tx.personalMemoryStore.delete(userId, id);
          return;
        }
        const memory = memories.find((m) => m.id === action.memoryId);
        if (!memory || memory.text !== (action.kind === "memory_update" ? action.oldText : action.text)) throw new Error("Memory changed; review again");
        if (action.kind === "memory_update") await tx.personalMemoryStore.update(userId, memory.id, memoryText(action.text), false);
        else await tx.personalMemoryStore.delete(userId, memory.id);
      });
      return { kind: action.kind };
    }
    case "update_profile": {
      const patch = profilePatchSchema.parse({
        ...(action.name !== undefined ? { name: action.name } : {}),
        ...(action.salary !== undefined ? { salary: piastersToEgpString(action.salary) } : {}),
        ...(action.payDay !== undefined ? { payDay: action.payDay } : {}),
        ...(action.language !== undefined ? { language: action.language } : {}),
      });
      await patchProfile(db, userId, patch);
      return { kind: action.kind, ...(action.language !== undefined ? { languageChangedTo: action.language } : {}) };
    }
    case "edit_entry": {
      await db.transaction(async (tx) => {
        await tx.lockUserForChannelMutation(userId);
        const existing = await getTxn(tx, userId, action.entryId);
        if (!existing) throw new EntryNotFound("entry not found");
        const category = (await getCategories(tx, userId)).find(c => c.id === existing.categoryId);
        if (!category || !isDeepStrictEqual(action.previous, {
          date: existing.date, amount: existing.amount, type: existing.type, categoryKey: category.key,
          merchantNorm: existing.merchantNorm, note: existing.note,
        })) throw new ChannelLedgerConflict("stale_record", "entry changed; review again");
        await applyEntryEdit({
          tx, userId, id: action.entryId, existing, today: today(),
          edit: { amount: action.amount, type: action.type, categoryKey: action.categoryKey,
            date: action.date, merchantNorm: action.merchantNorm, note: action.note,
            expectedRevision: action.expectedRevision },
        });
      });
      return { kind: action.kind };
    }
    case "delete_entry": {
      await db.transaction(async (tx) => {
        await tx.lockUserForChannelMutation(userId);
        const existing = await tx.getTxnChannelState(userId, action.entryId);
        if (!existing || existing.deletedAt !== null || existing.revision !== action.expectedRevision) {
          throw new ChannelLedgerConflict("stale_record", "entry changed; review again");
        }
        const entry = await getTxn(tx, userId, action.entryId);
        const category = entry && (await getCategories(tx, userId)).find(c => c.id === entry.categoryId);
        if (!entry || entry.date !== action.date || entry.amount !== action.amount ||
          entry.merchantNorm !== action.merchantNorm || entry.note !== action.note || (category?.key ?? null) !== action.categoryKey) {
          throw new ChannelLedgerConflict("stale_record", "entry changed; review again");
        }
        if (!(await deleteChannelAwareTxn(tx, userId, action.entryId))) throw new EntryNotFound("entry not found");
      });
      return { kind: action.kind, deletedEntryId: action.entryId };
    }
  }
}

export async function executeAgentActions(
  db: Db,
  userId: number,
  actions: AgentAction[],
  now: Date,
  confirmationId?: string,
): Promise<{ results: ExecutedActionResult[]; deletedEntryIds: number[]; languageChangedTo?: "ar" | "en" }> {
  // A failed Telegram batch is reopened for retry. Roll back earlier actions too.
  return db.transaction(async (tx) => executeBatch(tx, userId, actions, now, confirmationId));
}

async function executeBatch(db: Db, userId: number, actions: AgentAction[], now: Date, confirmationId?: string) {
  const results: ExecutedActionResult[] = [];
  const deletedEntryIds: number[] = [];
  let languageChangedTo: "ar" | "en" | undefined;

  for (const [index, action] of actions.entries()) {
    const key = confirmationId ? createHash("sha256").update(`telegram:${confirmationId}:${index}`).digest("hex") : undefined;
    const result = key ? await executeReviewedAction(db, userId, action, now, key) : await executeAgentAction(db, userId, action, now);
    results.push(result);
    if (result.deletedEntryId !== undefined) deletedEntryIds.push(result.deletedEntryId);
    if (result.languageChangedTo !== undefined) languageChangedTo = result.languageChangedTo;
  }

  return { results, deletedEntryIds, languageChangedTo };
}

const reviewedOperations = new WeakMap<Db, Map<number, Promise<unknown>>>();

/** Serialize reviewed operations with their durable receipt in the same transaction. */
export async function executeReviewedAction(db: Db, userId: number, action: AgentAction, now: Date, key: string): Promise<ExecutedActionResult> {
  const byUser = reviewedOperations.get(db) ?? new Map<number, Promise<unknown>>();
  reviewedOperations.set(db, byUser);
  const previousOperation = byUser.get(userId) ?? Promise.resolve();
  const operation = previousOperation.then(() => db.transaction(async (tx) => {
    await tx.lockUserForChannelMutation(userId);
    const digest = createHash("sha256").update(JSON.stringify(action)).digest("hex");
    const previous = await tx.getAssistantConfirmation(userId, key);
    if (previous !== null) {
      if (previous !== digest) throw new Error("Confirmation idempotency key already used for different inputs");
      return { kind: action.kind, ...(action.kind === "delete_entry" ? { deletedEntryId: action.entryId } : {}),
        ...(action.kind === "update_profile" && action.language ? { languageChangedTo: action.language } : {}) };
    }
    const result = await executeAgentAction(tx, userId, action, now, key);
    await tx.insertAssistantConfirmation(userId, key, digest);
    return result;
  }));
  const settled = operation.catch(() => {});
  byUser.set(userId, settled);
  void settled.then(() => { if (byUser.get(userId) === settled) byUser.delete(userId); });
  return operation;
}
