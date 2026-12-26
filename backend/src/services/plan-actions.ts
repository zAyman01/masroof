import { isDeepStrictEqual } from "node:util";
import { getCategories } from "@/db/categories";
import type { Db } from "@/db/client";
import { listFixedItems, listGoals, listTargets } from "@/db/repo";
import { todayCairo } from "@/lib/today";
import { foldText } from "@masroof/domain/text";
import type { PlanAction } from "./plan-action-schema";
import { planActionToken } from "./plan-action-token";
import { fixedItemSchema, findingBodySchema, goalPatchSchema, targetBodySchema } from "./business-input";
import { applyValidatedFinding, BusinessError, createTarget, removeFixedItem, removeTarget, saveFixedItem } from "./plan-business";
import { createGoal, deleteGoalById, updateGoal } from "./goals";
import { parseNewGoal } from "./goal-input";
import { getFindings } from "./coach";
import { ChannelLedgerConflict } from "./channel-ledger";
import type { ExecutedActionResult } from "./actions";

export function piastersToEgpString(piasters: number): string {
  const sign = piasters < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(piasters));
  const whole = Math.trunc(abs / 100);
  const frac = abs % 100;
  return frac === 0 ? `${sign}${whole}` : `${sign}${whole}.${String(frac).padStart(2, "0")}`;
}

/** Executes one server-reviewed goal, fixed-item, target or finding proposal. */
export async function executePlanAction(
  db: Db,
  userId: number,
  action: PlanAction,
  now: Date,
  creationKey?: string,
): Promise<ExecutedActionResult> {
  const today = () => todayCairo(now);
  const { previewToken, ...input } = action as PlanAction & { previewToken: string };
  if (!previewToken || planActionToken(userId, input) !== previewToken) {
    throw new ChannelLedgerConflict("stale_record", "plan preview changed; review again");
  }

  switch (action.kind) {
    case "create_goal": {
      if (!(await db.getUser(userId))) throw new BusinessError(404, "no profile");
      const date = today();
      const parsed = parseNewGoal({
        name: action.name,
        target: piastersToEgpString(action.target),
        saved: piastersToEgpString(action.saved),
        deadline: action.deadline,
        monthlyContribution: piastersToEgpString(action.monthlyContribution),
      }, date);
      if (parsed.error) throw new BusinessError(400, parsed.error);
      await createGoal(db, userId, date, parsed.data, creationKey);
      return { kind: action.kind };
    }
    case "update_goal": {
      const existing = (await listGoals(db, userId)).find((g) => g.id === action.goalId);
      if (!isDeepStrictEqual(existing, action.previous)) throw new ChannelLedgerConflict("stale_record", "goal changed; review again");
      const patch = goalPatchSchema.parse({ name: action.name, target: piastersToEgpString(action.target),
        saved: piastersToEgpString(action.saved), deadline: action.deadline,
        monthlyContribution: piastersToEgpString(action.monthlyContribution) });
      if (!(await updateGoal(db, userId, today(), action.goalId, patch))) throw new ChannelLedgerConflict("stale_record", "goal changed; review again");
      return { kind: action.kind };
    }
    case "delete_goal": {
      const existing = (await listGoals(db, userId)).find((g) => g.id === action.goalId);
      if (!isDeepStrictEqual(existing, action.previous)) throw new ChannelLedgerConflict("stale_record", "goal changed; review again");
      if (!(await deleteGoalById(db, userId, action.goalId))) throw new ChannelLedgerConflict("stale_record", "goal changed; review again");
      return { kind: action.kind };
    }
    case "upsert_fixed_item": {
      const category = (await getCategories(db, userId)).find(c => c.key === action.categoryKey && c.kind === "expense");
      if (!category) throw new ChannelLedgerConflict("stale_record", "category changed; review again");
      const items = await listFixedItems(db, userId);
      const matches = items.filter(i => i.categoryId === category.id && foldText(i.name) === foldText(action.name));
      if (action.fixedItemId === undefined && matches.length > 1) throw new ChannelLedgerConflict("stale_record", "fixed item changed; review again");
      const existing = action.fixedItemId === undefined ? matches[0] ?? null : items.find(i => i.id === action.fixedItemId);
      if (!isDeepStrictEqual(existing, action.previous)) throw new ChannelLedgerConflict("stale_record", "fixed item changed; review again");
      const input = fixedItemSchema.parse({ id: action.fixedItemId, name: action.name, categoryKey: action.categoryKey,
        expected: piastersToEgpString(action.expected) });
      await saveFixedItem(db, userId, input);
      return { kind: action.kind };
    }
    case "delete_fixed_item": {
      const existing = (await listFixedItems(db, userId)).find((i) => i.id === action.fixedItemId);
      if (!isDeepStrictEqual(existing, action.previous)) throw new ChannelLedgerConflict("stale_record", "fixed item changed; review again");
      await removeFixedItem(db, userId, action.fixedItemId);
      return { kind: action.kind };
    }
    case "create_target": {
      const input = targetBodySchema.parse({ kind: action.targetKind,
        ...(action.categoryKey ? { categoryKey: action.categoryKey } : {}),
        ...(action.amount !== null ? { amount: piastersToEgpString(action.amount) } : {}) });
      await createTarget(db, userId, today(), input);
      return { kind: action.kind };
    }
    case "delete_target": {
      const existing = (await listTargets(db, userId)).find((t) => t.id === action.targetId);
      if (!isDeepStrictEqual(existing, action.previous)) throw new ChannelLedgerConflict("stale_record", "target changed; review again");
      await removeTarget(db, userId, action.targetId);
      return { kind: action.kind };
    }
    case "finding_action": {
      const finding = (await getFindings(db, userId, today())).findings.find(f => f.key === action.findingKey);
      if (!finding || finding.type !== action.findingType || action.subject !== (finding.key.split(":")[1] ?? "").slice(0, 60)) {
        throw new ChannelLedgerConflict("stale_record", "finding changed; review again");
      }
      const input = findingBodySchema.parse({ key: action.findingKey, action: action.action,
        ...(action.action === "accept" ? { target: { kind: action.targetKind, categoryId: action.categoryId,
          ...(action.amount != null ? { amount: piastersToEgpString(action.amount) } : {}) } } : {}) });
      await applyValidatedFinding(db, userId, today(), { key: input.key, action: input.action,
        ...(input.target ? { target: { kind: input.target.kind, categoryId: input.target.categoryId ?? null, amount: input.target.amount ?? null } } : {}) });
      return { kind: action.kind };
    }
  }
}
