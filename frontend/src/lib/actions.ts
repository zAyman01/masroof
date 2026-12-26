import type { PlanAction } from "./plan-action";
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

export type { TargetKind } from "./plan-action";

export type AgentAction =
  | PlanAction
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
;
