"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { SearchIcon } from "lucide-react";
import { Ledger } from "@/components/Ledger";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { LedgerRow } from "@/lib/dashboard";
import { catName, type CategoryOption } from "@/lib/category-options";
import { fill } from "@/lib/insights";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { filterRows, type LedgerFilter } from "@/lib/ledger-filter";
import { findRowPeriod, parseTxnHash } from "@/lib/ledger-groups";
import { cn } from "@/lib/utils";

const EMPTY_ROWS: LedgerRow[] = [];

function Chips<V extends string>({ label, value, options, onChange }: { label: string; value: V; options: { v: V; text: string }[]; onChange: (v: V) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-x-3">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          aria-pressed={value === o.v}
          onClick={() => onChange(o.v)}
          className={cn(
            "min-h-11 px-2 text-sm font-medium underline-offset-[7px] outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
            value === o.v ? "font-bold text-green underline decoration-margin decoration-2" : "text-ink-2 hover:text-ink",
          )}
        >
          {o.text}
        </button>
      ))}
    </div>
  );
}

/** The ledger with a search field and type / nature chips above it; optionally shows `idleContent` (e.g. years/months) until a search or filter is active. */
export function LedgerView({
  rows: loadedRows,
  t,
  lang,
  title,
  searchPlaceholder,
  idleContent,
  showFilters = true,
  total = false,
  forwardHash = false,
  userId,
  onLoadMore,
  loadingMore = false,
  categories,
  categoryKey,
  onCategoryChange,
}: {
  rows: LedgerRow[] | undefined;
  t: Dict;
  lang: Lang;
  title: string;
  searchPlaceholder?: string;
  idleContent?: ReactNode;
  showFilters?: boolean;
  total?: boolean;
  forwardHash?: boolean;
  userId?: number;
  /** Fetches the next page of records. The ledger is served a page at a time. */
  onLoadMore?: () => void;
  loadingMore?: boolean;
  /** The category filter. When given it is shown on every ledger view and filters on the server. */
  categories?: CategoryOption[];
  categoryKey?: string;
  onCategoryChange?: (key: string) => void;
}) {
  const rows = loadedRows ?? EMPTY_ROWS;
  const router = useRouter();
  const id = useId();
  const [f, setF] = useState<LedgerFilter>({ query: "", type: "all", nature: "all" });
  const categoryFiltering = Boolean(categoryKey);
  const filtering = f.query.trim() !== "" || categoryFiltering || (showFilters && (f.type !== "all" || f.nature !== "all"));
  const shown = useMemo(
    () => filterRows(rows, showFilters ? f : { query: f.query, type: "all", nature: "all" }),
    [rows, f, showFilters],
  );

  useEffect(() => {
    if (!forwardHash) return;
    const txnId = parseTxnHash(window.location.hash);
    if (txnId === null) return;
    const period = findRowPeriod(rows, txnId);
    if (period) router.replace(`/ledger/${period.year}/${period.month}#txn-${txnId}`);
  }, [forwardHash, rows, router]);

  const placeholder = searchPlaceholder ?? t.filterSearch;

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="relative">
          <label htmlFor={`${id}-q`} className="sr-only">
            {placeholder}
          </label>
          <SearchIcon className="pointer-events-none absolute inset-s-0 top-1/2 size-4 -translate-y-1/2 text-ink-2" aria-hidden />
          <input
            id={`${id}-q`}
            type="search"
            value={f.query}
            placeholder={placeholder}
            onChange={(e) => setF({ ...f, query: e.target.value })}
            className="field ps-7"
          />
        </div>
        {categories && onCategoryChange && (
          <div className="max-w-xs">
            <label htmlFor={`${id}-cat`} className="sr-only">
              {t.categoryFilterLabel}
            </label>
            <NativeSelect id={`${id}-cat`} value={categoryKey ?? ""} onChange={(e) => onCategoryChange(e.target.value)}>
              <option value="">{t.allCategories}</option>
              {categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {catName(c, lang)}
                  {c.archived ? ` (${t.categoryArchivedTag})` : ""}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
        {showFilters && (
          <>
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
          </>
        )}
        {loadedRows && (filtering || !idleContent) && (
          <p aria-live="polite" className="num text-sm text-ink-2">
            {fill(t.filterCount, { n: localDigits(shown.length, lang) })}
          </p>
        )}
      </div>
      {idleContent && !filtering ? (
        idleContent
      ) : !loadedRows ? null : shown.length === 0 && rows.length > 0 ? (
        <p className="border-y border-dashed border-rule py-5 font-hand text-2xl text-ink-2">{t.filterNone}</p>
      ) : (
        <>
          <Ledger rows={shown} t={t} lang={lang} title={title} total={total} userId={userId} />
          {onLoadMore && (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={onLoadMore}
                disabled={loadingMore}
                aria-busy={loadingMore}
                className="h-11 min-w-40"
              >
                {loadingMore ? t.ledgerLoading : t.ledgerLoadMore}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
