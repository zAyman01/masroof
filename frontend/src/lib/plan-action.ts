import type { Goal } from "@/services/goals";
import type { Target } from "@/services/coach";
import type { Piasters } from "@masroof/domain/types";

export type TargetKind = "weekly_allowance" | "category_cap" | "goal_boost" | "bill_review";

type FixedItem = { id: number; name: string; categoryId: number; expectedAmount: Piasters };
type Reviewed = { previewToken: string };

export type PlanAction = Reviewed & (
  | { kind: "create_goal"; name: string; target: Piasters; saved: Piasters; deadline: string; monthlyContribution: Piasters }
  | { kind: "update_goal"; goalId: number; name: string; target: Piasters; saved: Piasters; deadline: string | null; monthlyContribution: Piasters; previous: Goal }
  | { kind: "delete_goal"; goalId: number; name: string; target: Piasters; saved: Piasters; previous: Goal }
  | { kind: "upsert_fixed_item"; fixedItemId?: number; name: string; categoryKey: string; expected: Piasters; previous: FixedItem | null }
  | { kind: "delete_fixed_item"; fixedItemId: number; name: string; categoryKey: string | null; expected: Piasters; previous: FixedItem }
  | { kind: "create_target"; targetKind: TargetKind; categoryKey: string | null; amount: Piasters | null }
  | { kind: "delete_target"; targetId: number; targetKind: TargetKind; categoryKey: string | null; amount: Piasters | null; previous: Target }
  | { kind: "finding_action"; findingKey: string; action: "accept" | "dismiss" | "snooze" | "not_helpful"; findingType: string; subject: string;
      targetKind?: TargetKind; categoryId?: number; categoryKey?: string | null; amount?: Piasters | null }
);
