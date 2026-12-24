"use client";

import { useState } from "react";
import { LedgerPeriods, LedgerSummaryStrip } from "@/components/LedgerPeriods";
import { LedgerView } from "@/components/LedgerView";
import { QueryStatus } from "@/components/QueryStatus";
import { dict, localDigits, type Lang } from "@/lib/i18n";
import { monthName } from "@/lib/ledger-groups";
import { todayCairo } from "@/lib/today";
import { useLang } from "@/lib/use-dict";
import { useCategoriesQuery, useLedgerInfiniteQuery, useLedgerSummaryQuery, type LedgerTotalsDto } from "@/store/api";

function periods(summary: LedgerTotalsDto, lang: Lang, year?: string) {
  const t = dict(lang);
  const items = year
    ? summary.months.map(({ month, ...totals }) => ({
        key: month, label: monthName(year, month, lang), href: `/ledger/${year}/${month}`, ...totals,
      }))
    : summary.years.map(({ year, ...totals }) => ({
        key: year, label: localDigits(year, lang), href: `/ledger/${year}`, ...totals,
      }));
  return (
    <LedgerPeriods
      title={year ? t.ledgerMonthsList : t.ledgerYearsList}
      emptyText={year ? t.ledgerEmptyYear : t.ledgerEmpty}
      items={items}
      t={t}
      lang={lang}
    />
  );
}

type LedgerResultsProps = {
  userId: number;
  title: string;
  searchPlaceholder: string;
  year?: string;
  month?: string;
};

export function LedgerResults({ userId, title, searchPlaceholder, year, month }: LedgerResultsProps) {
  const lang = useLang();
  const t = dict(lang);
  const [categoryKey, setCategoryKey] = useState("");
  const scope = { year, month, category: categoryKey || undefined };
  const categories = useCategoriesQuery();
  const records = useLedgerInfiniteQuery({ today: todayCairo(), ...scope });
  const totals = useLedgerSummaryQuery(scope);
  const summary = totals.currentData;
  const loadedRows = records.currentData?.pages.flatMap((page) => page.rows);
  const rows = records.isError && !loadedRows?.length ? undefined : loadedRows;
  const retryRows = records.isFetchNextPageError ? records.fetchNextPage : records.refetch;

  return (
    <>
      {summary && summary.count > 0 && <LedgerSummaryStrip {...summary} t={t} lang={lang} />}
      <QueryStatus
        lang={lang}
        requests={[
          [t.recordsTitle, { ...records, refetch: retryRows }],
          [t.total, totals],
          [t.categoryFilterLabel, categories],
        ]}
      />
      <LedgerView
        rows={rows}
        t={t}
        lang={lang}
        title={title}
        searchPlaceholder={searchPlaceholder}
        showFilters={!!month}
        total={!!month}
        forwardHash={!year}
        userId={userId}
        categories={categories.currentData?.categories}
        categoryKey={categoryKey}
        onCategoryChange={setCategoryKey}
        idleContent={!month && summary && periods(summary, lang, year)}
        onLoadMore={records.hasNextPage && !records.isError ? () => void records.fetchNextPage() : undefined}
        loadingMore={records.isFetchingNextPage}
      />
    </>
  );
}
