import { canConfirmInstallmentAction, type InstallmentPlanPreview } from "./installment-action";

type Frequency = "weekly" | "monthly";

export type GameyaCreationInput = {
  name: string;
  categoryId?: number;
  frequency: Frequency;
  regularAmount: number;
  nextDueDate: string;
  remainingCount: number;
  expectedGross: number | null;
  turnDate: string | null;
  requestId: string;
};

export type GameyaPayoutInput = {
  date: string;
  amount: number;
  requestId: string;
  spendingChannelId: number | null;
  withheldRowId: number | null;
  withheldAmount: number;
};

export type GameyaPayoutPreview = Omit<GameyaPayoutInput, "requestId"> & {
  planId: number;
  planName: string;
  expectedGross: number | null;
  grossBefore: number;
  grossAfter: number;
  receivedAfter: boolean;
  channelName: string | null;
  withheldDueDate: string | null;
};

type CompletionInput = { action: "accept" | "complete" } | { action: "correct"; expectedGross: number };

export type GameyaAction =
  | { kind: "create_gameya"; input: GameyaCreationInput;
      preview: { before: null; after: InstallmentPlanPreview["after"] & {
        frequency: Frequency; expectedGross: number | null; turnDate: string | null;
      } }; previewToken: string }
  | { kind: "record_gameya_payout"; planId: number; input: GameyaPayoutInput;
      preview: GameyaPayoutPreview; previewToken: string }
  | { kind: "complete_gameya_payout"; planId: number; input: CompletionInput;
      preview: { planId: number; planName: string; action: CompletionInput["action"];
        expectedGross: number | null; expectedGrossAfter: number | null; grossReceived: number;
        received: boolean; receivedAfter: boolean }; previewToken: string };

const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
const nonnegative = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const date = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

/** Fail closed if a restored proposal lacks its reviewed schedule or payout effects. */
export function canConfirmGameyaAction(action: GameyaAction): boolean {
  if (!action.preview || !action.input || typeof action.previewToken !== "string" || !action.previewToken) return false;
  if (action.kind === "create_gameya") {
    const after = action.preview.after;
    if (!after || !["weekly", "monthly"].includes(after.frequency)
      || after.frequency !== action.input.frequency || after.expectedGross !== action.input.expectedGross
      || after.turnDate !== action.input.turnDate || (after.expectedGross !== null && !positive(after.expectedGross))
      || (after.turnDate !== null && !date(after.turnDate))) return false;
    return canConfirmInstallmentAction({
      kind: "create_installment_plan",
      input: { name: action.input.name, monthlyAmount: action.input.regularAmount, nextDueDate: action.input.nextDueDate },
      preview: action.preview,
    });
  }
  if (action.kind === "complete_gameya_payout") {
    const p = action.preview;
    const input = action.input;
    return positive(action.planId) && p.planId === action.planId && typeof p.planName === "string" && !!p.planName.trim()
      && p.action === input.action && (p.expectedGross === null || positive(p.expectedGross))
      && nonnegative(p.grossReceived) && typeof p.received === "boolean"
      && (input.action === "correct"
        ? positive(input.expectedGross) && input.expectedGross >= p.grossReceived
          && p.expectedGrossAfter === input.expectedGross && p.receivedAfter === (p.grossReceived >= input.expectedGross)
        : (input.action === "accept" || input.action === "complete") && p.grossReceived > 0
          && (input.action === "complete") === (p.expectedGross === null)
          && p.expectedGrossAfter === p.expectedGross && p.receivedAfter === true);
  }
  const p = action.preview;
  const input = action.input;
  return positive(action.planId) && p.planId === action.planId && typeof p.planName === "string" && !!p.planName.trim()
    && date(p.date) && p.date === input.date && positive(p.amount) && p.amount === input.amount
    && nonnegative(p.withheldAmount) && p.withheldAmount === input.withheldAmount
    && (p.withheldRowId === null ? p.withheldAmount === 0 && p.withheldDueDate === null
      : positive(p.withheldRowId) && positive(p.withheldAmount) && date(p.withheldDueDate))
    && p.withheldRowId === input.withheldRowId && p.spendingChannelId === input.spendingChannelId
    && (p.spendingChannelId === null || positive(p.spendingChannelId))
    && (p.expectedGross === null || positive(p.expectedGross))
    && nonnegative(p.grossBefore) && nonnegative(p.grossAfter)
    && p.grossAfter === p.grossBefore + p.amount + p.withheldAmount
    && typeof p.receivedAfter === "boolean" && p.receivedAfter === (p.expectedGross !== null && p.grossAfter >= p.expectedGross)
    && (p.channelName === null || typeof p.channelName === "string");
}
