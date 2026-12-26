import type { Piasters } from "@masroof/domain/types";
import type { InstallmentPlanPreview, NewInstallmentPlanInput, UpdateInstallmentPlanInput } from "./installment-action";
import type { PaymentPreviewDto } from "@/services/installments";
import type { InstallmentLifecycleAction } from "./installment-lifecycle-action";
import type { GameyaAction } from "./gameya-action";
import type { ChannelChangeAction } from "./channel-change-action";

export type InstallmentExpenseLinkPreview = PaymentPreviewDto & {
  transactionId: number;
  expense: { categoryId: number; spendingChannelId: number | null; merchantNorm: string; note: string };
};

export type TargetKind = "weekly_allowance" | "category_cap" | "goal_boost" | "bill_review";

export type AgentAction =
  | ChannelChangeAction
  | GameyaAction
  | InstallmentLifecycleAction
  | { kind: "pay_installment"; planId: number; input: { rowId: number; amount: number; date: string; categoryId: number; spendingChannelId: number | null };
      preview: PaymentPreviewDto; previewToken: string; categoryNameAr?: string; categoryNameEn?: string; channelName?: string | null }
  | { kind: "link_installment_expense"; planId: number; input: { rowId: number; transactionId: number };
      preview: InstallmentExpenseLinkPreview; previewToken: string; categoryNameAr?: string; categoryNameEn?: string; channelName?: string | null }
  | { kind: "create_installment_plan"; input: NewInstallmentPlanInput; preview: InstallmentPlanPreview }
  | { kind: "update_installment_plan"; planId: number; input: UpdateInstallmentPlanInput; preview: InstallmentPlanPreview; previewToken: string }
  | { kind: "create_debt"; name: string; originalAmount: Piasters; notes: string | null; repayByDate: string | null }
  | { kind: "pay_debt"; debtId: number; debtName: string; amount: Piasters; date: string; categoryId: number; spendingChannelId: number | null; remainingBefore: Piasters;
      previewToken: string; categoryNameAr: string; categoryNameEn: string; channelName: string | null;
      safeToSpendBefore: { available: Piasters; safePerDay: Piasters }; safeToSpendAfter: { available: Piasters; safePerDay: Piasters } }
  | { kind: "memory_save"; text: string; conversationId?: string }
  | { kind: "memory_update"; memoryId: string; oldText: string; text: string }
  | { kind: "memory_delete"; memoryId: string; text: string }
  | { kind: "memory_clear"; count: number; memoryIds: string[] }
  | {
      kind: "create_goal";
      name: string;
      target: Piasters;
      saved: Piasters;
      deadline: string;
      monthlyContribution: Piasters;
    }
  | {
      kind: "update_goal";
      goalId: number;
      name: string;
      target: Piasters;
      saved: Piasters;
      deadline: string | null;
      monthlyContribution: Piasters;
    }
  | {
      kind: "upsert_fixed_item";
      fixedItemId?: number;
      name: string;
      categoryKey: string;
      expected: Piasters;
    }
  | {
      kind: "create_target";
      targetKind: TargetKind;
      categoryKey: string | null;
      amount: Piasters | null;
    }
  | {
      kind: "update_profile";
      salary?: Piasters;
      payDay?: number;
      name?: string;
      language?: "ar" | "en";
    }
  | {
      kind: "delete_entry";
      entryId: number;
      expectedRevision: number;
      date: string;
      amount: Piasters;
      merchantNorm: string;
      note: string;
      categoryKey: string | null;
    }
  | {
      kind: "edit_entry";
      entryId: number;
      expectedRevision: number;
      previous: { date: string; amount: Piasters; type: "expense" | "income"; categoryKey: string; merchantNorm: string; note: string };
      date: string;
      amount: Piasters;
      type: "expense" | "income";
      categoryKey: string;
      merchantNorm: string;
      note: string;
    }
  | {
      kind: "delete_goal";
      goalId: number;
      name: string;
      target: Piasters;
      saved: Piasters;
    }
  | {
      kind: "delete_fixed_item";
      fixedItemId: number;
      name: string;
      categoryKey: string | null;
      expected: Piasters;
    }
  | {
      kind: "delete_target";
      targetId: number;
      targetKind: TargetKind;
      categoryKey: string | null;
      amount: Piasters | null;
    }
  | {
      kind: "finding_action";
      findingKey: string;
      action: "accept" | "dismiss" | "snooze" | "not_helpful";
      findingType: string;
      subject: string;
      targetKind?: TargetKind;
      categoryId?: number;
      categoryKey?: string | null;
      amount?: Piasters | null;
    };
