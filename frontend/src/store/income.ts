import { apiSlice } from "./api";

type IncomeTerms = { salary: number; channelId: number; payDay: number };

export type CycleIncome = {
  salary: number;
  postedSalary: number;
  delayed: boolean;
  delayedAmount?: number;
  outstanding?: Array<{ start: string; amount: number }>;
  payDay: number;
  channelId: number | null;
  nextPayday: string;
  pending: Partial<IncomeTerms> | null;
  allocationConflict: boolean;
};

export type IncomeChange =
  | { effective: "current"; delayed: false; cycleStart: string }
  | { effective: "current"; salary?: number; channelId?: number; delayed?: boolean }
  | ({ effective: "next" } & Partial<IncomeTerms>);

const incomeUrl = "spending-channels/income";

export const incomeApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    cycleIncome: builder.query<CycleIncome, void>({
      query: () => incomeUrl,
      providesTags: ["Channels"],
    }),
    updateIncome: builder.mutation<CycleIncome, IncomeChange>({
      query: (body) => ({ url: incomeUrl, method: "PATCH", body }),
      invalidatesTags: (_saved, error) => error ? [] : [
        "Channels", "Splits", "Profile", "Settings", "Dashboard", "Ledger",
        "Insights", "Goals", "Statements", "Installments", "Debts",
      ],
    }),
  }),
});

export const { useCycleIncomeQuery, useUpdateIncomeMutation } = incomeApi;
