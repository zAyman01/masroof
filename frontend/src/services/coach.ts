import type { Finding } from "@masroof/domain/finding";
import type { Piasters } from "@masroof/domain/types";

export type TargetKind = "weekly_allowance" | "category_cap" | "goal_boost" | "bill_review";
export type Target = {
  id: number;
  findingKey: string;
  kind: TargetKind;
  categoryId: number | null;
  amount: Piasters | null;
  fromCycle: string;
  createdOn: string | null;
};

export type TargetProgress = { spent: Piasters; limit: Piasters; basis: "cycle" | "week" };
export type CoachTarget = { target: Target; progress: TargetProgress | null };

export type CoachPayload = {
  suppressed: boolean;
  findings: Finding[];
  targets: CoachTarget[];
};
