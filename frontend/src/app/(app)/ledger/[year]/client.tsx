"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { LedgerBreadcrumb, LedgerHeader, LedgerPeriods, LedgerSummaryStrip } from "@/components/LedgerPeriods";
import { LedgerView } from "@/components/LedgerView";
import { localDigits } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { monthName, parseYearParam } from "@/lib/ledger-groups";
import { staticLedgerYearParams } from "@/lib/ledger-static-params";
import { todayCairo } from "@/lib/today";
import { useDict, useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { useCategoriesQuery, useLedgerInfiniteQuery, useLedgerSummaryQuery } from "@/store/api";

export function LedgerYearClient() {
  const params = useParams<{ year: string }>();
  const t = useDict();
  const lang = useLang();
  const profile = useRequireProfile();
  const year = parseYearParam(params.year);
  const [categoryKey, setCategoryKey] = useState("");
  const category = categoryKey || undefined;
  const { data: categoriesData } = useCategoriesQuery(undefined, { skip: !profile });
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage } = useLedgerInfiniteQuery(
    { today: todayCairo(), year: year ?? undefined, category },
    { skip: !profile || !year },
  );
  // The totals and the month list cover the whole year, not the page on screen, so they come
  // from the server.
  const { data: totals } = useLedgerSummaryQuery({ year: year ?? undefined, category }, { skip: !profile || !year });

  if (!profile || !year) return null;

  const rows = data?.pages.flatMap((page) => page.rows) ?? [];
  const yearLabel = localDigits(year, lang);
  const summary = totals ?? { count: 0, spent: 0, income: 0, net: 0 };
  const months = (totals?.months ?? []).map((m) => ({
    key: m.month,
    label: monthName(year, m.month, lang),
    href: `/ledger/${year}/${m.month}`,
    count: m.count,
    spent: m.spent,
    income: m.income,
  }));

  return (
    <div className="space-y-6">
      <LedgerBreadcrumb
        label={t.recordsTitle}
        items={[
          { label: t.ledgerBackAll, href: "/ledger" },
          { label: yearLabel },
        ]}
      />
      <LedgerHeader title={yearLabel} t={t} />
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
        title={yearLabel}
        searchPlaceholder={fill(t.ledgerSearchYear, { year: yearLabel })}
        showFilters={false}
        userId={profile.id}
        categories={categoriesData?.categories}
        categoryKey={categoryKey}
        onCategoryChange={setCategoryKey}
        idleContent={
          <LedgerPeriods
            title={t.ledgerMonthsList}
            emptyText={t.ledgerEmptyYear}
            items={months}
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
