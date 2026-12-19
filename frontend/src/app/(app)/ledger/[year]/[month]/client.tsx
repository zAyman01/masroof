"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { LedgerBreadcrumb, LedgerHeader, LedgerSummaryStrip } from "@/components/LedgerPeriods";
import { LedgerView } from "@/components/LedgerView";
import { localDigits } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { monthName, parseMonthParam, parseYearParam } from "@/lib/ledger-groups";
import { staticLedgerMonthParams } from "@/lib/ledger-static-params";
import { todayCairo } from "@/lib/today";
import { useDict, useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { useCategoriesQuery, useLedgerInfiniteQuery, useLedgerSummaryQuery } from "@/store/api";

export function LedgerMonthClient() {
  const params = useParams<{ year: string; month: string }>();
  const t = useDict();
  const lang = useLang();
  const profile = useRequireProfile();
  const year = parseYearParam(params.year);
  const month = parseMonthParam(params.month);
  const [categoryKey, setCategoryKey] = useState("");
  const category = categoryKey || undefined;
  const { data: categoriesData } = useCategoriesQuery(undefined, { skip: !profile });
  const window = { today: todayCairo(), year: year ?? undefined, month: month ?? undefined, category };
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage } = useLedgerInfiniteQuery(window, {
    skip: !profile || !year || !month,
  });
  // The totals cover the whole month, not the page on screen, so they come from the server.
  const { data: totals } = useLedgerSummaryQuery(
    { year: year ?? undefined, month: month ?? undefined, category },
    { skip: !profile || !year || !month },
  );

  if (!profile || !year || !month) return null;

  const rows = data?.pages.flatMap((page) => page.rows) ?? [];
  const yearLabel = localDigits(year, lang);
  const monthLabel = monthName(year, month, lang);
  const fullTitle = `${monthLabel} ${yearLabel}`;
  const summary = totals ?? { count: 0, spent: 0, income: 0, net: 0 };

  return (
    <div className="space-y-6">
      <LedgerBreadcrumb
        label={t.recordsTitle}
        items={[
          { label: t.ledgerBackAll, href: "/ledger" },
          { label: yearLabel, href: `/ledger/${year}` },
          { label: monthLabel },
        ]}
      />
      <LedgerHeader title={fullTitle} t={t} />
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
        title={fullTitle}
        searchPlaceholder={fill(t.ledgerSearchMonth, { month: fullTitle })}
        showFilters
        total
        userId={profile.id}
        categories={categoriesData?.categories}
        categoryKey={categoryKey}
        onCategoryChange={setCategoryKey}
        onLoadMore={hasNextPage ? () => void fetchNextPage() : undefined}
        loadingMore={isFetchingNextPage}
      />
    </div>
  );
}
