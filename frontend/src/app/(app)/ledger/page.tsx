"use client";

import { useState } from "react";
import { LedgerHeader, LedgerPeriods, LedgerSummaryStrip } from "@/components/LedgerPeriods";
import { LedgerView } from "@/components/LedgerView";
import { localDigits } from "@/lib/i18n";
import { todayCairo } from "@/lib/today";
import { useDict, useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { useCategoriesQuery, useLedgerInfiniteQuery, useLedgerSummaryQuery } from "@/store/api";

export default function LedgerPage() {
  const profile = useRequireProfile();
  const lang = useLang();
  const t = useDict();
  const [categoryKey, setCategoryKey] = useState("");
  const { data: categoriesData } = useCategoriesQuery(undefined, { skip: !profile });
  const category = categoryKey || undefined;
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage } = useLedgerInfiniteQuery(
    { today: todayCairo(), category },
    { skip: !profile },
  );
  // The totals and the year list cover the whole history, not the page on screen, so they come
  // from the server.
  const { data: totals } = useLedgerSummaryQuery({ category }, { skip: !profile });
  const rows = data?.pages.flatMap((page) => page.rows) ?? [];
  if (!profile) return null;
  const summary = totals ?? { count: 0, spent: 0, income: 0, net: 0 };
  const years = (totals?.years ?? []).map((y) => ({
    key: y.year,
    label: localDigits(y.year, lang),
    href: `/ledger/${y.year}`,
    count: y.count,
    spent: y.spent,
    income: y.income,
  }));

  return (
    <div className="space-y-8">
      <LedgerHeader title={t.recordsTitle} subtitle={t.recordsIntro} t={t} />
      {summary.count > 0 && (
        <LedgerSummaryStrip
          count={summary.count}
          spent={summary.spent}
          income={summary.income}
          net={summary.net}
          t={t}
          lang={lang}
        />
      )}
      <LedgerView
        rows={rows}
        t={t}
        lang={lang}
        title={t.recordsTitle}
        searchPlaceholder={t.ledgerSearchAll}
        showFilters={false}
        forwardHash
        userId={profile.id}
        categories={categoriesData?.categories}
        categoryKey={categoryKey}
        onCategoryChange={setCategoryKey}
        idleContent={
          <LedgerPeriods
            title={t.ledgerYearsList}
            emptyText={t.ledgerEmpty}
            items={years}
            t={t}
            lang={lang}
          />
        }
        onLoadMore={hasNextPage ? () => void fetchNextPage() : undefined}
        loadingMore={isFetchingNextPage}
      />
    </div>
  );
}
