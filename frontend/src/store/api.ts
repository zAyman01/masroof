import { createApi, fetchBaseQuery, type BaseQueryFn, type FetchArgs, type FetchBaseQueryError } from "@reduxjs/toolkit/query/react";
import { API_URL } from "@/lib/api-url";
import { isPublicPath } from "@/lib/public-paths";
import type { CategoryOption } from "@/lib/category-options";
import type { DashboardDto, LedgerRow } from "@/lib/dashboard";
import type { ChannelOverview } from "@/lib/channels";
import { encodeCursor } from "@/lib/link-expense";
import type { SpendingChannelOption } from "@/components/SpendingChannelPicker";
import type { GoalView } from "@/services/goals";
import type {
  CreateDebtBody,
  UpdateDebtBody,
  DebtsDto,
  DebtPaymentPreviewDto,
  DebtReceiptDto,
  DebtDepositDto,
  DebtRepaymentResultDto,
  EditDebtReceiptBody,
  LinkableDebtExpensesDto,
  PersonalDebtDto,
  RecordDebtReceiptBody,
  ScheduleDebtBody,
  WaiveDebtDatesBody,
} from "@/services/debts";
import type {
  CancellationPreviewDto,
  CreateInstallmentPlanBody,
  GameyaBody,
  PayoutBody,
  DaftarDto,
  InstallmentPlanDto,
  LinkableCursor,
  LinkableExpensesDto,
  MoveFixedItemBody,
  MovePreviewBody,
  MovePreviewDto,
  MoveResultDto,
  PaymentPreviewDto,
  PaymentResultDto,
  RestorePreviewDto,
  SettleBody,
  SettlePreviewDto,
  SettleResultDto,
  UpdateInstallmentPlanBody,
} from "@/services/installments";
import type { Category } from "@masroof/domain/types";
import type { Finding } from "@masroof/domain/finding";
import type { Target, TargetProgress } from "@/services/coach";

/**
 * The API origin. It is a build-time variable because the browser calls the API directly - there
 * is no server to read it at runtime. Both services must stay on one registrable domain so the
 * session cookie keeps being same-site.
 */
export { API_URL };

/** The typed failure reason from an API error, or a generic one. */
export function apiFailureReason(error: unknown): string {
  const reason = (error as { data?: { reason?: string } })?.data?.reason;
  return typeof reason === "string" ? reason : "failed";
}

/** The retry delay from a rate-limited API error, in seconds. */
export function apiRetryAfter(error: unknown): number | undefined {
  const retry = (error as { data?: { retryAfterSec?: number } })?.data?.retryAfterSec;
  return typeof retry === "number" ? retry : undefined;
}

/** The message an API error carries, or a fallback. */
export function apiErrorMessage(error: unknown, fallback: string): string {
  const body = (error as { data?: { error?: string; reason?: string } })?.data;
  if (typeof body?.error === "string" && body.error) return body.error;
  if (typeof body?.reason === "string" && body.reason) return body.reason;
  return fallback;
}

export type ProfileDto = {
  id: number;
  name: string;
  language: "ar" | "en";
  salary: number;
  payDay: number;
};

export type SettingsDto = {
  name: string;
  language: "ar" | "en";
  salary: number;
  payDay: number;
  fixedItems: Array<{ id: number; name: string; categoryKey: string; expected: number }>;
};

export type PersonalMemory = {
  id: string;
  text: string;
  source: "settings" | "explicit" | "inferred" | "legacy";
  sources: Array<{ conversationId: string }>;
  createdAt: number;
  updatedAt: number;
};

export type PersonalMemoryDto = { enabled: boolean; memories: PersonalMemory[] };

/**
 * The body of a settings save.
 *
 * The read shape carries money in piasters; the write shape carries it as the EGP text the user
 * typed, so the two are separate types rather than one with a cast.
 */
export type SaveSettingsBody = {
  name: string;
  language: "ar" | "en";
  salary: string | number;
  payDay: number;
  fixedItems: Array<{ name: string; categoryKey: string; expected: string | number }>;
  /** Categories made on the setup screen before a profile exists; fixedItems may use their key. */
  newCategories?: Array<{ key: string; name: string; kind: "expense" | "income"; nature: "fixed" | "variable" }>;
};

export type ChannelSetupDto = {
  spendingChannels: SpendingChannelOption[];
  incomeReceivingChannelId: number | null;
  lastUsedChannelId: number | null;
};

export type RecurringSplitDto = {
  recurringChannelSplits: Array<{
    sourceChannelId: number;
    mode: "percentage" | "flat_amount";
    destinations: Array<{ channelId: number; shareBasisPoints?: number; flatAmount?: number }>;
  }>;
};

export type InsightsDto = {
  suppressed: boolean;
  findings: Finding[];
  targets: Array<{ target: Target; progress: TargetProgress | null }>;
  categories: Category[];
  safePerDay: number;
  recurring: Array<{
    seriesKey: string;
    merchantNorm: string;
    amounts: number[];
    lastAmount: number;
    priceChangePct: number | null;
    evidenceIds: number[];
  }>;
};

export type TelegramStatusDto = {
  configured: boolean;
  botUsername: string | null;
  botUrl: string | null;
  linked: boolean;
  linkedAt: string | null;
};

/** One page of ledger rows, with the cursor that resumes after the last row. */
export type LedgerPageDto = { rows: LedgerRow[]; nextCursor: string | null };

/** Totals for a ledger window, and the same totals per calendar year and month. */
export type LedgerTotalsDto = {
  count: number;
  spent: number;
  income: number;
  net: number;
  years: Array<{ year: string; count: number; spent: number; income: number }>;
  months: Array<{ month: string; count: number; spent: number; income: number }>;
};

/** The window a ledger request covers. */
export type LedgerWindow = { today: string; year?: string; month?: string; category?: string };

type ChannelRow = { channelId: number; kindName: string; incomeReceived: number; transfersIn: number; transfersOut: number; expenses: number; remaining: number };
type UnassignedRow = { income: number; expenses: number; remaining: number };
export type ChannelCycleReport = { channels: ChannelRow[]; unassigned: UnassignedRow };

export type AuthFailure = {
  ok: false;
  reason: string;
  retryAfterSec?: number;
};

export type AuthOk = { ok: true; confirmed?: boolean; redirectTo?: string };

const rawBaseQuery = fetchBaseQuery({
  baseUrl: `${API_URL}/api`,
  // The session cookie lives on the API origin, so every call has to carry it.
  credentials: "include",
});

const refreshBaseQuery = fetchBaseQuery({
  baseUrl: `${API_URL}/api`,
  credentials: "include",
  responseHandler: "text",
});

let refreshing: Promise<boolean | null> | null = null;
async function refreshSession(api: Parameters<typeof rawBaseQuery>[1], extra: Parameters<typeof rawBaseQuery>[2]) {
  if (!refreshing) {
    refreshing = (async () => {
      const refreshed = await refreshBaseQuery({ url: "auth/refresh", method: "POST" }, api, extra);
      if (!refreshed.error) return true;
      return refreshed.error.status === 401 ? false : null;
    })().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

/**
 * A 401 can also mean the access token expired while Render was asleep. Try one explicit refresh,
 * retry the request, and only redirect when the server confirms the session is invalid.
 */
const baseQuery: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = async (args, api, extra) => {
  const result = await rawBaseQuery(args, api, extra);
  const onPublicPage = typeof window !== "undefined" && isPublicPath(window.location.pathname);
  const url = typeof args === "string" ? args : args.url;
  if (result.error?.status !== 401 || typeof window === "undefined" || onPublicPage || url === "auth/refresh") return result;

  const refreshed = await refreshSession(api, extra);
  if (refreshed) return rawBaseQuery(args, api, extra);
  if (refreshed === false) window.location.assign("/login");
  return result;
};

export const apiSlice = createApi({
  reducerPath: "api",
  baseQuery,
  tagTypes: ["Profile", "Settings", "Dashboard", "Insights", "Ledger", "Goals", "Channels", "Splits", "Telegram", "Categories", "Evidence", "Installments", "Debts", "PersonalMemory"],
  endpoints: (builder) => ({
    // ---- reads -------------------------------------------------------------
    profile: builder.query<{ profile: ProfileDto | null }, void>({
      query: () => "profile",
      providesTags: ["Profile"],
    }),
    categories: builder.query<{ categories: CategoryOption[] }, void>({
      query: () => "categories",
      providesTags: ["Categories"],
    }),
    settings: builder.query<SettingsDto, void>({
      query: () => "settings",
      providesTags: ["Settings", "Profile"],
    }),
    personalMemory: builder.query<PersonalMemoryDto, void>({
      query: () => "settings/memory",
      providesTags: ["PersonalMemory"],
    }),
    addPersonalMemory: builder.mutation<{ memory: PersonalMemory }, { text: string }>({
      query: (body) => ({ url: "settings/memory", method: "POST", body }),
      invalidatesTags: ["PersonalMemory"],
    }),
    addLegacyPersonalMemory: builder.mutation<{ memory: PersonalMemory }, { text: string }>({
      query: (body) => ({ url: "settings/memory/legacy", method: "POST", body }),
      invalidatesTags: ["PersonalMemory"],
    }),
    editPersonalMemory: builder.mutation<{ memory: PersonalMemory }, { id: string; text: string }>({
      query: ({ id, text }) => ({ url: `settings/memory/${encodeURIComponent(id)}`, method: "PATCH", body: { text } }),
      invalidatesTags: ["PersonalMemory"],
    }),
    deletePersonalMemory: builder.mutation<void, string>({
      query: (id) => ({ url: `settings/memory/${encodeURIComponent(id)}`, method: "DELETE" }),
      invalidatesTags: ["PersonalMemory"],
    }),
    clearPersonalMemory: builder.mutation<void, void>({
      query: () => ({ url: "settings/memory", method: "DELETE" }),
      invalidatesTags: ["PersonalMemory"],
    }),
    setPersonalMemoryEnabled: builder.mutation<{ enabled: boolean }, { enabled: boolean }>({
      query: (body) => ({ url: "settings/memory", method: "PATCH", body }),
      invalidatesTags: ["PersonalMemory"],
    }),
    dashboard: builder.query<DashboardDto, { today: string }>({
      query: ({ today }) => ({ url: "dashboard", params: { today } }),
      providesTags: ["Dashboard"],
    }),
    insights: builder.query<InsightsDto, { today: string }>({
      query: ({ today }) => ({ url: "insights", params: { today } }),
      providesTags: ["Insights"],
    }),
    ledger: builder.infiniteQuery<LedgerPageDto, LedgerWindow, string | undefined>({
      // The ledger is served a page at a time: the newest rows first, and a cursor that resumes
      // after the last row of the page.
      infiniteQueryOptions: {
        initialPageParam: undefined,
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
      },
      query({ queryArg, pageParam }) {
        return {
          url: "ledger",
          params: {
            today: queryArg.today,
            year: queryArg.year,
            month: queryArg.month,
            category: queryArg.category,
            cursor: pageParam,
          },
        };
      },
      providesTags: ["Ledger"],
    }),
    ledgerSummary: builder.query<LedgerTotalsDto, { year?: string; month?: string; category?: string }>({
      query: ({ year, month, category }) => ({ url: "ledger/summary", params: { year, month, category } }),
      providesTags: ["Ledger"],
    }),
    goals: builder.query<{ goals: GoalView[] }, { today: string }>({
      query: ({ today }) => ({ url: "goals", params: { today } }),
      providesTags: ["Goals"],
    }),
    installments: builder.query<DaftarDto, { today: string }>({
      query: ({ today }) => ({ url: "installments", params: { today } }),
      providesTags: ["Installments"],
    }),
    /** The flexible personal debts: what they were owed for, what was repaid and what is left. */
    debts: builder.query<DebtsDto, { today: string }>({
      query: ({ today }) => ({ url: "debts", params: { today } }),
      providesTags: ["Debts"],
    }),
    /** The same picker, read on demand: the pages after the first one. */
    lazyLinkableDebtExpenses: builder.query<
      LinkableDebtExpensesDto,
      { debtId: number; search?: string; categoryId?: number; channelId?: number | "unassigned"; cursor?: LinkableCursor }
    >({
      query: ({ debtId, search, categoryId, channelId, cursor }) => ({
        url: `debts/${debtId}/linkable`,
        params: {
          search: search === undefined || search === "" ? undefined : search,
          categoryId: categoryId === undefined ? undefined : String(categoryId),
          channelId: channelId === undefined ? undefined : channelId === "unassigned" ? "unassigned" : String(channelId),
          cursor: cursor === undefined ? undefined : encodeCursor(cursor),
        },
      }),
      providesTags: ["Debts"],
    }),
    /** The expenses the user can repay a debt with: unlinked, live, and their own. */
    linkableDebtExpenses: builder.query<
      LinkableDebtExpensesDto,
      { debtId: number; search?: string; categoryId?: number; channelId?: number | "unassigned"; cursor?: LinkableCursor }
    >({
      query: ({ debtId, search, categoryId, channelId, cursor }) => ({
        url: `debts/${debtId}/linkable`,
        params: {
          search: search === undefined || search === "" ? undefined : search,
          categoryId: categoryId === undefined ? undefined : String(categoryId),
          channelId: channelId === undefined ? undefined : channelId === "unassigned" ? "unassigned" : String(channelId),
          cursor: cursor === undefined ? undefined : encodeCursor(cursor),
        },
      }),
      providesTags: ["Debts"],
    }),
    /** The expenses the user can link to a row: unlinked, live, and their own. */
    linkableExpenses: builder.query<
      LinkableExpensesDto,
      { planId: number; rowId?: number; search?: string; categoryId?: number; channelId?: number | "unassigned"; cursor?: LinkableCursor }
    >({
      query: ({ planId, rowId, search, categoryId, channelId, cursor }) => ({
        url: `installments/${planId}/linkable`,
        params: {
          rowId: rowId === undefined ? undefined : String(rowId),
          search: search === undefined || search === "" ? undefined : search,
          categoryId: categoryId === undefined ? undefined : String(categoryId),
          channelId: channelId === undefined ? undefined : channelId === "unassigned" ? "unassigned" : String(channelId),
          cursor: cursor === undefined ? undefined : encodeCursor(cursor),
        },
      }),
      providesTags: ["Installments"],
    }),
    channelOverview: builder.query<ChannelOverview, { date?: string }>({
      query: ({ date }) => ({ url: "spending-channels/overview", params: date ? { date } : {} }),
      providesTags: ["Channels"],
    }),
    channelCycle: builder.query<ChannelCycleReport, { date: string }>({
      query: ({ date }) => ({ url: "spending-channels/cycle", params: { date } }),
      providesTags: ["Channels"],
    }),
    spendingChannels: builder.query<ChannelSetupDto, { includeArchived?: boolean } | void>({
      query: (arg) => ({ url: "spending-channels", params: arg?.includeArchived ? { includeArchived: "true" } : {} }),
      providesTags: ["Channels"],
    }),
    recurringSplits: builder.query<RecurringSplitDto, void>({
      query: () => "recurring-channel-splits",
      providesTags: ["Splits"],
    }),
    telegramStatus: builder.query<TelegramStatusDto, void>({
      query: () => "telegram/status",
      providesTags: ["Telegram"],
    }),
    evidence: builder.query<{ evidence: Array<{ id: number; transactionId: number; url: string; mimeType: string }> }, { ids: number[] }>({
      query: ({ ids }) => ({ url: "evidence", params: { ids: ids.join(",") } }),
      providesTags: ["Evidence"],
    }),

    // ---- auth --------------------------------------------------------------
    signIn: builder.mutation<AuthOk | AuthFailure, { email: string; password: string }>({
      query: (body) => ({ url: "auth/signin", method: "POST", body }),
    }),
    signUp: builder.mutation<
      AuthOk | AuthFailure,
      { email: string; password: string; confirmPassword: string; next?: string; lang?: "ar" | "en" }
    >({
      query: (body) => ({ url: "auth/signup", method: "POST", body }),
    }),
    resendConfirmation: builder.mutation<AuthOk | AuthFailure, { email: string; next?: string; lang?: "ar" | "en" }>({
      query: (body) => ({ url: "auth/resend", method: "POST", body }),
    }),
    requestRecovery: builder.mutation<AuthOk | AuthFailure, { email: string; lang?: "ar" | "en" }>({
      query: (body) => ({ url: "auth/recovery", method: "POST", body }),
    }),
    confirmLink: builder.mutation<
      (AuthOk & { redirectTo: string }) | (AuthFailure & { isRecovery: boolean }),
      { tokenHash?: string; type?: string; code?: string; flow?: string; next?: string }
    >({
      query: (body) => ({ url: "auth/confirm", method: "POST", body }),
    }),
    completeReset: builder.mutation<AuthOk | AuthFailure, { password: string; confirmPassword: string }>({
      query: (body) => ({ url: "auth/reset", method: "POST", body }),
    }),
    changePassword: builder.mutation<
      AuthOk | AuthFailure,
      { currentPassword: string; password: string; confirmPassword: string }
    >({
      query: (body) => ({ url: "auth/password", method: "POST", body }),
    }),
    signOut: builder.mutation<{ ok: boolean }, void>({
      query: () => ({ url: "auth/signout", method: "POST" }),
      invalidatesTags: ["Profile"],
    }),

    // ---- writes ------------------------------------------------------------
    updateProfileLanguage: builder.mutation<unknown, { language: "ar" | "en" }>({
      query: (body) => ({ url: "settings/language", method: "PATCH", body }),
      invalidatesTags: ["Profile", "Settings"],
    }),
    createCategory: builder.mutation<
      { category: CategoryOption },
      { name: string; kind: "expense" | "income"; nature?: "fixed" | "variable" }
    >({
      query: (body) => ({ url: "categories", method: "POST", body }),
      invalidatesTags: ["Categories", "Insights", "Dashboard"],
    }),
    updateCategory: builder.mutation<
      { category: CategoryOption },
      { id: number; name?: string; nature?: "fixed" | "variable"; archived?: boolean }
    >({
      query: ({ id, ...body }) => ({ url: `categories/${id}`, method: "PATCH", body }),
      invalidatesTags: ["Categories", "Insights", "Dashboard", "Ledger"],
    }),
    saveSettings: builder.mutation<unknown, SaveSettingsBody>({
      query: (body) => ({ url: "settings", method: "POST", body }),
      invalidatesTags: ["Settings", "Profile", "Dashboard", "Ledger", "Goals", "Categories", "Installments"],
    }),
    updateProfile: builder.mutation<{ name: string; language: "ar" | "en"; salary: number; payDay: number }, { name?: string; salary?: string | number; payDay?: number; language?: "ar" | "en" }>({
      query: (body) => ({ url: "settings/profile", method: "PATCH", body }),
      invalidatesTags: ["Profile", "Settings", "Dashboard", "Installments"],
    }),
    saveFixedItem: builder.mutation<unknown, { id?: number; name: string; categoryKey: string; expected: string }>({
      query: (body) => ({ url: "settings/fixed-items", method: "POST", body }),
      invalidatesTags: ["Settings", "Dashboard", "Insights"],
    }),
    deleteFixedItem: builder.mutation<unknown, number>({
      query: (id) => ({ url: `settings/fixed-items/${id}`, method: "DELETE" }),
      invalidatesTags: ["Settings", "Dashboard", "Insights"],
    }),
    replaceSpendingChannels: builder.mutation<unknown, { kindNames: string[] }>({
      query: (body) => ({ url: "spending-channels", method: "PUT", body }),
      invalidatesTags: ["Channels", "Splits", "Dashboard"],
    }),
    renameSpendingChannel: builder.mutation<unknown, { id: number; kindName: string }>({
      query: ({ id, ...body }) => ({ url: `spending-channels/${id}`, method: "PATCH", body }),
      invalidatesTags: ["Channels", "Splits", "Dashboard"],
    }),
    createSpendingChannels: builder.mutation<unknown, { kindNames: string[]; incomeReceivingChannelKindName: string; incomeSplit?: unknown }>({
      query: (body) => ({ url: "spending-channels/setup", method: "POST", body }),
      invalidatesTags: ["Channels", "Splits", "Dashboard"],
    }),
    upsertRecurringSplit: builder.mutation<unknown, RecurringSplitDto["recurringChannelSplits"][number]>({
      query: (body) => ({ url: "recurring-channel-splits", method: "PUT", body }),
      invalidatesTags: ["Splits", "Channels", "Dashboard"],
    }),
    deleteRecurringSplit: builder.mutation<unknown, number>({
      query: (sourceId) => ({ url: `recurring-channel-splits/${sourceId}`, method: "DELETE" }),
      invalidatesTags: ["Splits", "Channels", "Dashboard"],
    }),
    createGoal: builder.mutation<unknown, { name: string; target: string | number; saved: string | number; deadline?: string | null; monthlyContribution: string | number; savingsChannelId?: number; requestKey?: string }>({
      query: ({ requestKey, ...body }) => ({ url: "goals", method: "POST", body, ...(requestKey ? { headers: { "Idempotency-Key": requestKey } } : {}) }),
      invalidatesTags: ["Goals", "Dashboard", "Channels"],
    }),
    contributeGoal: builder.mutation<{ claimed: number; transferred: number }, { id: number; amount: number }>({
      query: ({ id, amount }) => ({ url: `goals/${id}/contribute`, method: "POST", body: { amount } }),
      invalidatesTags: ["Goals", "Dashboard", "Channels", "Ledger"],
    }),
    createGameya: builder.mutation<{ plan: InstallmentPlanDto }, GameyaBody>({
      query: (body) => ({ url: "installments/gameya", method: "POST", body }),
      invalidatesTags: ["Installments", "Dashboard"],
    }),
    recordGameyaPayout: builder.mutation<{ plan: InstallmentPlanDto }, { id: number } & PayoutBody>({
      query: ({ id, ...body }) => ({ url: `installments/${id}/payouts`, method: "POST", body }),
      invalidatesTags: ["Installments", "Dashboard", "Ledger", "Channels", "Insights"],
    }),
    completeGameyaPayout: builder.mutation<
      { plan: InstallmentPlanDto },
      { id: number; action: "complete" | "accept" | "correct"; expectedGross?: string }
    >({
      query: ({ id, ...body }) => ({ url: `installments/${id}/payout-completion`, method: "POST", body }),
      invalidatesTags: ["Installments", "Dashboard"],
    }),
    createInstallmentPlan: builder.mutation<{ plan: InstallmentPlanDto }, CreateInstallmentPlanBody>({
      query: (body) => ({ url: "installments", method: "POST", body }),
      invalidatesTags: ["Installments", "Dashboard"],
    }),
    updateInstallmentPlan: builder.mutation<{ plan: InstallmentPlanDto }, { id: number } & UpdateInstallmentPlanBody>({
      query: ({ id, ...body }) => ({ url: `installments/${id}`, method: "PATCH", body }),
      invalidatesTags: ["Installments", "Dashboard"],
    }),
    previewInstallmentPayment: builder.mutation<
      PaymentPreviewDto,
      { planId: number; rowId?: number; amount?: string | number; date: string; categoryId?: number }
    >({
      query: ({ planId, ...body }) => ({ url: `installments/${planId}/preview`, method: "POST", body }),
    }),
    payInstallment: builder.mutation<
      { payment: PaymentResultDto },
      { planId: number; rowId?: number; amount: string; date: string; categoryId?: number; spendingChannelId?: number | null; batchId: string }
    >({
      query: ({ planId, ...body }) => ({ url: `installments/${planId}/payments`, method: "POST", body }),
      invalidatesTags: ["Installments", "Dashboard", "Ledger", "Channels"],
    }),
    undoInstallmentPayment: builder.mutation<{ id: number }, number>({
      query: (id) => ({ url: `installments/payments/${id}/undo`, method: "POST" }),
      invalidatesTags: ["Installments", "Dashboard", "Ledger", "Channels"],
    }),
    /** Links a Ledger expense the user already recorded to one row, in full. */
    linkInstallmentExpense: builder.mutation<
      { payment: PaymentResultDto },
      { planId: number; rowId: number; transactionId: number }
    >({
      query: ({ planId, ...body }) => ({ url: `installments/${planId}/link`, method: "POST", body }),
      invalidatesTags: ["Installments", "Dashboard", "Ledger", "Channels"],
    }),
    /** Removes the link and keeps the expense: it goes back to being ordinary spending. */
    unlinkInstallmentPayment: builder.mutation<{ id: number }, number>({
      query: (id) => ({ url: `installments/payments/${id}/unlink`, method: "POST" }),
      invalidatesTags: ["Installments", "Dashboard", "Ledger", "Channels"],
    }),
    /** What paying the plan off would do: the exact amount and the rows it settles. */
    previewInstallmentSettlement: builder.mutation<
      SettlePreviewDto,
      { planId: number; date: string; categoryId?: number }
    >({
      query: ({ planId, ...body }) => ({ url: `installments/${planId}/settle/preview`, method: "POST", body }),
    }),
    /** Pays the plan off: one expense for the exact sum of the remainders. */
    settleInstallmentPlan: builder.mutation<{ settlement: SettleResultDto }, { planId: number } & SettleBody>({
      query: ({ planId, ...body }) => ({ url: `installments/${planId}/settle`, method: "POST", body }),
      invalidatesTags: ["Installments", "Dashboard", "Ledger", "Channels"],
    }),
    /** Undoes a payoff: the expense and every allocation it made go together. */
    undoInstallmentSettlement: builder.mutation<{ id: number }, number>({
      query: (id) => ({ url: `installments/settlements/${id}/undo`, method: "POST" }),
      invalidatesTags: ["Installments", "Dashboard", "Ledger", "Channels"],
    }),
    /** Removes a payoff's allocations and keeps the expense as ordinary spending. */
    unlinkInstallmentSettlement: builder.mutation<{ id: number }, number>({
      query: (id) => ({ url: `installments/settlements/${id}/unlink`, method: "POST" }),
      invalidatesTags: ["Installments", "Dashboard", "Ledger", "Channels"],
    }),
    /** What cancelling the plan would do: the unpaid amount and the reserve it releases. */
    previewInstallmentCancellation: builder.mutation<CancellationPreviewDto, { planId: number }>({
      query: ({ planId }) => ({ url: `installments/${planId}/cancel/preview`, method: "POST", body: {} }),
    }),
    /** Stops tracking the plan: the unpaid remainders are voided, the payments stay. */
    cancelInstallmentPlan: builder.mutation<
      { plan: InstallmentPlanDto },
      { planId: number; reason?: string | null }
    >({
      query: ({ planId, ...body }) => ({ url: `installments/${planId}/cancel`, method: "POST", body }),
      invalidatesTags: ["Installments", "Dashboard", "Ledger", "Channels"],
    }),
    /** What restoring the plan would do: the reserve that comes back. */
    previewInstallmentRestore: builder.mutation<RestorePreviewDto, { planId: number }>({
      query: ({ planId }) => ({ url: `installments/${planId}/restore/preview`, method: "POST", body: {} }),
    }),
    /** Brings the plan back: its rows start reserving again. */
    restoreInstallmentPlan: builder.mutation<{ plan: InstallmentPlanDto }, { planId: number }>({
      query: ({ planId }) => ({ url: `installments/${planId}/restore`, method: "POST", body: {} }),
      invalidatesTags: ["Installments", "Dashboard", "Ledger", "Channels"],
    }),
    /** Removes a plan that has no linked payment. */
    deleteInstallmentPlan: builder.mutation<{ id: number }, number>({
      query: (id) => ({ url: `installments/${id}`, method: "DELETE" }),
      invalidatesTags: ["Installments", "Dashboard"],
    }),
    /** What moving a Fixed Cost into an installment plan would do. Nothing is written. */
    previewFixedItemMove: builder.mutation<MovePreviewDto, { fixedItemId: number } & MovePreviewBody>({
      query: ({ fixedItemId, ...body }) => ({
        url: `installments/fixed-items/${fixedItemId}/move/preview`,
        method: "POST",
        body,
      }),
    }),
    /**
     * Moves a Fixed Cost into an installment plan: the cost is retired from the current cycle
     * onward and exactly one plan is activated. A replayed request returns the first move.
     */
    moveFixedItemToInstallments: builder.mutation<MoveResultDto, { fixedItemId: number } & MoveFixedItemBody>({
      query: ({ fixedItemId, ...body }) => ({
        url: `installments/fixed-items/${fixedItemId}/move`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["Installments", "Settings", "Dashboard", "Ledger", "Channels"],
    }),
    /** Creates a debt. No funds are recorded: only what is owed. */
    createDebt: builder.mutation<{ debt: PersonalDebtDto }, CreateDebtBody>({
      query: (body) => ({ url: "debts", method: "POST", body }),
      invalidatesTags: ["Debts", "Dashboard"],
    }),
    updateDebt: builder.mutation<{ debt: PersonalDebtDto }, { debtId: number } & UpdateDebtBody>({
      query: ({ debtId, ...body }) => ({ url: `debts/${debtId}`, method: "PATCH", body }),
      invalidatesTags: ["Debts", "Dashboard"],
    }),
    /** What a repayment would do. Nothing is written. */
    previewDebtRepayment: builder.mutation<
      DebtPaymentPreviewDto,
      { debtId: number; amount?: string; date: string; categoryId?: number }
    >({
      query: ({ debtId, ...body }) => ({ url: `debts/${debtId}/preview`, method: "POST", body }),
    }),
    /** Records one repayment: one Ledger expense and one channel debit. */
    payDebt: builder.mutation<
      { repayment: DebtRepaymentResultDto },
      { debtId: number; amount: string; date: string; categoryId: number; spendingChannelId?: number | null; batchId: string }
    >({
      query: ({ debtId, ...body }) => ({ url: `debts/${debtId}/repayments`, method: "POST", body }),
      invalidatesTags: ["Debts", "Dashboard", "Ledger", "Channels"],
    }),
    /** Links an expense the user already recorded. The channel is not charged again. */
    linkDebtExpense: builder.mutation<{ repayment: DebtRepaymentResultDto }, { debtId: number; transactionId: number }>({
      query: ({ debtId, ...body }) => ({ url: `debts/${debtId}/link`, method: "POST", body }),
      invalidatesTags: ["Debts", "Dashboard", "Ledger", "Channels"],
    }),
    /** Immediate Undo of a repayment: the link goes, and the expense with it when the debt made it. */
    undoDebtRepayment: builder.mutation<{ id: number }, number>({
      query: (id) => ({ url: `debts/repayments/${id}/undo`, method: "POST" }),
      invalidatesTags: ["Debts", "Dashboard", "Ledger", "Channels"],
    }),
    /** Removes the link and keeps the expense: it goes back to being ordinary spending. */
    unlinkDebtRepayment: builder.mutation<{ id: number }, number>({
      query: (id) => ({ url: `debts/repayments/${id}/unlink`, method: "POST" }),
      invalidatesTags: ["Debts", "Dashboard", "Ledger", "Channels"],
    }),
    /**
     * Agrees a schedule for a debt: the dated dues for exactly what it still owes. No debt,
     * expense or channel movement is written.
     */
    scheduleDebt: builder.mutation<{ debt: PersonalDebtDto }, { debtId: number } & ScheduleDebtBody>({
      query: ({ debtId, ...body }) => ({ url: `debts/${debtId}/schedule`, method: "POST", body }),
      invalidatesTags: ["Debts", "Dashboard", "Installments"],
    }),
    /**
     * The lender waived the dates the user picked: they stop reserving, and the debt and its
     * payments stay exactly as they were.
     */
    waiveDebtDates: builder.mutation<{ debt: PersonalDebtDto }, { debtId: number } & WaiveDebtDatesBody>({
      query: ({ debtId, ...body }) => ({ url: `debts/${debtId}/schedule/waive`, method: "POST", body }),
      invalidatesTags: ["Debts", "Dashboard", "Installments"],
    }),
    /** Records the borrowed money received: a distinct channel inflow, never income. */
    recordDebtReceipt: builder.mutation<{ receipt: DebtReceiptDto }, { debtId: number } & RecordDebtReceiptBody>({
      query: ({ debtId, ...body }) => ({ url: `debts/${debtId}/receipts`, method: "POST", body }),
      invalidatesTags: ["Debts", "Channels"],
    }),
    debtDeposits: builder.query<{ deposits: DebtDepositDto[] }, void>({
      query: () => "debts/deposits",
      providesTags: ["Debts", "Ledger", "Channels", "Categories"],
    }),
    linkDebtDeposit: builder.mutation<
      { receipt: DebtReceiptDto },
      { debtId: number; transactionId: number; requestId: string }
    >({
      query: ({ debtId, ...body }) => ({ url: `debts/${debtId}/receipts/link`, method: "POST", body }),
      invalidatesTags: ["Debts", "Ledger", "Channels", "Dashboard", "Insights", "Splits"],
    }),
    convertDebtReceipt: builder.mutation<{ id: number }, number>({
      query: (id) => ({ url: `debts/receipts/${id}/convert`, method: "POST" }),
      invalidatesTags: ["Debts", "Ledger", "Channels", "Dashboard", "Insights", "Splits"],
    }),
    /** Corrects a receipt's amount, date, channel or note; both Pay Cycles replay. */
    editDebtReceipt: builder.mutation<{ receipt: DebtReceiptDto }, { receiptId: number } & EditDebtReceiptBody>({
      query: ({ receiptId, ...body }) => ({ url: `debts/receipts/${receiptId}`, method: "PATCH", body }),
      invalidatesTags: ["Debts", "Channels"],
    }),
    /** Soft-deletes a receipt: the channel loses the inflow, refused when it was already spent. */
    deleteDebtReceipt: builder.mutation<{ id: number }, number>({
      query: (id) => ({ url: `debts/receipts/${id}/delete`, method: "POST" }),
      invalidatesTags: ["Debts", "Channels"],
    }),
    /** Brings a deleted receipt back: the channel is credited once again. */
    restoreDebtReceipt: builder.mutation<{ id: number }, number>({
      query: (id) => ({ url: `debts/receipts/${id}/restore`, method: "POST" }),
      invalidatesTags: ["Debts", "Channels"],
    }),
    createChannelTransfer: builder.mutation<unknown, { date: string; amount: number; fromChannelId: number; toChannelId: number; note: string; batchId: string }>({
      query: (body) => ({ url: "channel-transfers", method: "POST", body }),
      invalidatesTags: ["Channels", "Dashboard", "Ledger"],
    }),
    assignEntryChannel: builder.mutation<unknown, { id: number; spendingChannelId: number | null }>({
      query: ({ id, ...body }) => ({ url: `entries/${id}`, method: "PATCH", body }),
      invalidatesTags: ["Ledger", "Channels", "Installments", "Debts"],
    }),
    /** Corrects one expense. The linked installment payments are the ones the Ledger offers. */
    updateEntry: builder.mutation<
      unknown,
      { id: number; amount?: string; date?: string; categoryKey?: string }
    >({
      query: ({ id, ...body }) => ({ url: `entries/${id}`, method: "PATCH", body }),
      invalidatesTags: ["Ledger", "Dashboard", "Channels", "Installments", "Debts"],
    }),
    restoreEntry: builder.mutation<unknown, { id: number }>({
      query: ({ id }) => ({ url: `entries/${id}`, method: "PATCH", body: { restore: true } }),
      invalidatesTags: ["Ledger", "Dashboard", "Channels", "Installments", "Debts"],
    }),
    deleteEntry: builder.mutation<unknown, { id: number }>({
      query: ({ id }) => ({ url: `entries/${id}`, method: "DELETE" }),
      invalidatesTags: ["Ledger", "Dashboard", "Channels", "Installments", "Debts"],
    }),
    createEntries: builder.mutation<{ ids: number[] }, unknown>({
      query: (body) => ({ url: "entries", method: "POST", body }),
      invalidatesTags: ["Ledger", "Dashboard", "Channels"],
    }),
    undoBatch: builder.mutation<unknown, { ids: number[] }>({
      query: (body) => ({ url: "entries/undo-batch", method: "POST", body }),
      invalidatesTags: ["Ledger", "Dashboard", "Channels", "Installments", "Debts"],
    }),
    findingAction: builder.mutation<unknown, { key: string; action: string; target?: unknown }>({
      query: (body) => ({ url: "findings", method: "POST", body }),
      invalidatesTags: ["Insights", "Dashboard"],
    }),
    telegramLinkToken: builder.mutation<{ url: string }, void>({
      query: () => ({ url: "telegram/link-token", method: "POST" }),
      invalidatesTags: ["Telegram"],
    }),
    telegramUnlink: builder.mutation<{ ok: boolean }, void>({
      query: () => ({ url: "telegram/link", method: "DELETE" }),
      invalidatesTags: ["Telegram"],
    }),
  }),
});

export const {
  useProfileQuery,
  useCategoriesQuery,
  useSettingsQuery,
  usePersonalMemoryQuery,
  useAddPersonalMemoryMutation,
  useAddLegacyPersonalMemoryMutation,
  useEditPersonalMemoryMutation,
  useDeletePersonalMemoryMutation,
  useClearPersonalMemoryMutation,
  useSetPersonalMemoryEnabledMutation,
  useDashboardQuery,
  useInsightsQuery,
  useLedgerInfiniteQuery,
  useLedgerSummaryQuery,
  useGoalsQuery,
  useInstallmentsQuery,
  useLinkableExpensesQuery,
  useLazyLinkableExpensesQuery,
  useDebtsQuery,
  useLinkableDebtExpensesQuery,
  useLazyLinkableDebtExpensesQuery,
  useChannelOverviewQuery,
  useChannelCycleQuery,
  useSpendingChannelsQuery,
  useRecurringSplitsQuery,
  useTelegramStatusQuery,
  useEvidenceQuery,
  useSignInMutation,
  useSignUpMutation,
  useResendConfirmationMutation,
  useRequestRecoveryMutation,
  useConfirmLinkMutation,
  useCompleteResetMutation,
  useChangePasswordMutation,
  useSignOutMutation,
  useUpdateProfileLanguageMutation,
  useCreateCategoryMutation,
  useUpdateCategoryMutation,
  useSaveSettingsMutation,
  useUpdateProfileMutation,
  useSaveFixedItemMutation,
  useDeleteFixedItemMutation,
  useReplaceSpendingChannelsMutation,
  useRenameSpendingChannelMutation,
  useCreateSpendingChannelsMutation,
  useUpsertRecurringSplitMutation,
  useDeleteRecurringSplitMutation,
  useCreateGoalMutation,
  useContributeGoalMutation,
  useCreateGameyaMutation,
  useRecordGameyaPayoutMutation,
  useCompleteGameyaPayoutMutation,
  useCreateInstallmentPlanMutation,
  useUpdateInstallmentPlanMutation,
  usePreviewInstallmentPaymentMutation,
  usePayInstallmentMutation,
  useUndoInstallmentPaymentMutation,
  useLinkInstallmentExpenseMutation,
  useUnlinkInstallmentPaymentMutation,
  usePreviewInstallmentSettlementMutation,
  useSettleInstallmentPlanMutation,
  useUndoInstallmentSettlementMutation,
  useUnlinkInstallmentSettlementMutation,
  usePreviewInstallmentCancellationMutation,
  useCancelInstallmentPlanMutation,
  usePreviewInstallmentRestoreMutation,
  useRestoreInstallmentPlanMutation,
  useDeleteInstallmentPlanMutation,
  usePreviewFixedItemMoveMutation,
  useMoveFixedItemToInstallmentsMutation,
  useCreateDebtMutation,
  useUpdateDebtMutation,
  usePreviewDebtRepaymentMutation,
  usePayDebtMutation,
  useLinkDebtExpenseMutation,
  useUndoDebtRepaymentMutation,
  useUnlinkDebtRepaymentMutation,
  useScheduleDebtMutation,
  useWaiveDebtDatesMutation,
  useDebtDepositsQuery,
  useLinkDebtDepositMutation,
  useConvertDebtReceiptMutation,
  useRecordDebtReceiptMutation,
  useEditDebtReceiptMutation,
  useDeleteDebtReceiptMutation,
  useRestoreDebtReceiptMutation,
  useCreateChannelTransferMutation,
  useAssignEntryChannelMutation,
  useUpdateEntryMutation,
  useRestoreEntryMutation,
  useDeleteEntryMutation,
  useCreateEntriesMutation,
  useUndoBatchMutation,
  useFindingActionMutation,
  useTelegramLinkTokenMutation,
  useTelegramUnlinkMutation,
} = apiSlice;
