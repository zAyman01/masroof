"use client";

import { useId, useMemo, useState } from "react";
import { SearchIcon } from "lucide-react";
import { Ledger } from "@/components/Ledger";
import type { LedgerRow } from "@/lib/dashboard";
import { fill } from "@/lib/insights";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { filterRows, type LedgerFilter } from "@/lib/ledger-filter";
import { cn } from "@/lib/utils";

function Chips<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: { v: V; text: string }[]; onChange: (v: V) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          aria-pressed={value === o.v}
          onClick={() => onChange(o.v)}
          className={cn(
            "min-h-11 rounded-full px-4 text-sm font-medium outline-none ring-1 ring-border transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
            value === o.v ? "bg-primary text-primary-foreground ring-primary" : "bg-card hover:bg-secondary",
          )}
        >
          {o.text}
        </button>
      ))}
    </div>
  );
}

/** The full ledger with a search field and type / nature chips above it. */
export function LedgerView({ rows, t, lang, title }: { rows: LedgerRow[]; t: Dict; lang: Lang; title: string }) {
  const id = useId();
  const [f, setF] = useState<LedgerFilter>({ query: "", type: "all", nature: "all" });
  const shown = useMemo(() => filterRows(rows, f), [rows, f]);
  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div className="relative">
          <label htmlFor={`${id}-q`} className="sr-only">
            {t.filterSearch}
          </label>
          <SearchIcon className="pointer-events-none absolute inset-s-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            id={`${id}-q`}
            type="search"
            dir="auto"
            value={f.query}
            placeholder={t.filterSearch}
            onChange={(e) => setF({ ...f, query: e.target.value })}
            className="h-11 w-full rounded-xl border border-input bg-card ps-9 pe-3 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </div>
        <Chips
          label={t.type}
          value={f.type}
          onChange={(type) => setF({ ...f, type })}
          options={[{ v: "all", text: t.filterAll }, { v: "expense", text: t.typeExpense }, { v: "income", text: t.typeIncome }]}
        />
        <Chips
          label={t.filterNature}
          value={f.nature}
          onChange={(nature) => setF({ ...f, nature })}
          options={[{ v: "all", text: t.filterAll }, { v: "fixed", text: t.tagFixed }, { v: "variable", text: t.tagVariable }]}
        />
        <p aria-live="polite" className="num text-sm text-muted-foreground">
          {fill(t.filterCount, { n: localDigits(shown.length, lang) })}
        </p>
      </div>
      {shown.length === 0 && rows.length > 0 ? (
        <p className="rounded-2xl bg-card p-5 text-sm text-muted-foreground ring-1 ring-border">{t.filterNone}</p>
      ) : (
        <Ledger rows={shown} t={t} lang={lang} title={title} />
      )}
    </div>
  );
}
