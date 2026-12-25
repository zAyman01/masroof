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
  const current = currentData ? compareBudget(currentData.current, rows, today, recorded ? undefined : down) : null;
  const next = currentData ? compareBudget(currentData.next, rows, today, recorded ? undefined : down) : null;
  return <details className="rounded-xl border p-3 sm:col-span-2" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="min-h-11 cursor-pointer font-medium">{t.tryBudget}</summary>
    {down.amount > 0 && <label className="my-2 flex min-h-11 items-center gap-2">
      <input type="checkbox" checked={recorded} onChange={e => setRecorded(e.target.checked)} />{t.tryRecorded}
    </label>}
    {down.amount > 0 && !down.dueDate && !recorded && <p>{t.tryMissing}</p>}
    {isError ? <p role="alert">{t.daftarErrFailed}</p> : isFetching ? "…" : currentData && current && next && <>
      <section className="my-3 space-y-1" aria-live="polite">
        <h4 className="font-medium">{t.tryNow}</h4>
        <p className="text-xs"><bdi>{currentData.current.start} – {currentData.current.end}</bdi></p>
        <div className="flex flex-wrap justify-between gap-2 font-bold">
          <span>{t.tryBefore} {available(current.before)}</span><span>{t.tryAfter} {available(current.after)}</span>
        </div>
        <p className="text-sm">{t.tryImpact} · <span className={current.after < 0 ? "text-margin" : "text-ink-2"}>
          {current.after - current.before > 0 ? "+" : current.after - current.before < 0 ? "−" : ""}{money(Math.abs(current.after - current.before))}
        </span></p>
        <p className="text-sm">{t.tryDay} · {t.tryBefore} {available(current.dailyBefore)} · {t.tryAfter} {available(current.dailyAfter)}</p>
      </section>
      <details className="mt-2 border-t border-rule pt-2">
        <summary className="min-h-11 cursor-pointer text-sm font-medium">{t.tryNext}</summary>
        <div className="space-y-1 pb-2 text-sm">
          <p><bdi>{currentData.next.start} – {currentData.next.end}</bdi></p>
          <p>{t.tryBefore} {available(next.before)} · {t.tryAfter} {available(next.after)}</p>
          <p>{t.tryDay} · {t.tryBefore} {available(next.dailyBefore)} · {t.tryAfter} {available(next.dailyAfter)}</p>
          <p className={next.after < 0 ? "text-margin" : "text-ink-2"}>{t.tryImpact} ·
            {next.after - next.before > 0 ? "+" : next.after - next.before < 0 ? "−" : ""}{money(Math.abs(next.after - next.before))}
          </p>
        </div>
      </details>
      <details className="mt-2 border-t border-rule pt-2">
        <summary className="min-h-11 cursor-pointer text-sm font-medium">{t.tryAssumption}</summary>
        <p className="pb-2 text-sm">{t.trySalary} {money(currentData.assumedSalary)} · {t.tryFixed} {money(currentData.fixed)} · {t.trySavings} {money(currentData.savings)}</p>
      </details>
    </>}
  </details>;
}
