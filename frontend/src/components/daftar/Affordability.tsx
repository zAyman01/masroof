"use client";

import { useState } from "react";
import { Money } from "@/components/Money";
import { apiSlice } from "@/store/api";
import { compareBudget, type BudgetWindow, type ProposedDue } from "@/lib/affordability";
import type { Dict, Lang } from "@/lib/i18n";

type Estimate = { current: BudgetWindow; next: BudgetWindow; fixed: number; savings: number; assumedSalary: number };
const previewApi = apiSlice.injectEndpoints({
  endpoints: builder => ({
    affordability: builder.query<Estimate, string>({
      providesTags: ["Dashboard", "Installments", "Debts", "Goals", "Ledger"],
      query: today => ({ url: "installments/affordability", params: { today } }),
    }),
  }),
});

export function Affordability({ rows, today, lang, t, down }: {
  rows: ProposedDue[]; today: string; lang: Lang; t: Dict; down: ProposedDue;
}) {
  const [open, setOpen] = useState(false);
  const [recorded, setRecorded] = useState(false);
  const { currentData, isFetching, isError } = previewApi.useAffordabilityQuery(today, { skip: !open, refetchOnMountOrArgChange: true });
  const money = (n: number) => <Money value={n} lang={lang} />;
  const available = (n: number) => n < 0 ? <span className="text-margin">{t.tryShort} {money(-n)}</span> : money(n);
  return <details className="rounded-xl border p-3 sm:col-span-2" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">{t.tryBudget}</summary>
    {down.amount > 0 && <label className="my-2 flex min-h-11 items-center gap-2">
      <input type="checkbox" checked={recorded} onChange={e => setRecorded(e.target.checked)} />{t.tryRecorded}
    </label>}
    {down.amount > 0 && !down.dueDate && !recorded && <p>{t.tryMissing}</p>}
    {isError ? <p role="alert">{t.daftarErrFailed}</p> : isFetching ? "…" : currentData && <>
      {[currentData.current, currentData.next].map((window, index) => {
        const result = compareBudget(window, rows, today, recorded ? undefined : down);
        return <section key={window.start} className="my-3 space-y-1" aria-live="polite">
          <h4 className="font-medium">{index ? t.tryNext : t.tryNow}</h4>
          <p className="text-xs"><bdi>{window.start} – {window.end}</bdi></p>
          <div className="flex flex-wrap justify-between gap-2 font-bold">
            <span>{t.tryBefore} {available(result.before)}</span><span>{t.tryAfter} {available(result.after)}</span>
          </div>
          <p className="text-sm">{t.tryDay} · {t.tryBefore} {money(result.dailyBefore)} · {t.tryAfter} {money(result.dailyAfter)}</p>
        </section>;
      })}
      <p className="text-sm">{t.trySalary} {money(currentData.assumedSalary)} · {t.tryFixed} {money(currentData.fixed)} · {t.trySavings} {money(currentData.savings)}</p>
      <p className="text-sm">{t.tryAssumption}</p>
    </>}
  </details>;
}
