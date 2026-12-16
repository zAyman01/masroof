"use client";

import { useParams } from "next/navigation";
import { LedgerBreadcrumb, LedgerHeader, LedgerPeriods, LedgerSummaryStrip } from "@/components/LedgerPeriods";
import { LedgerView } from "@/components/LedgerView";
import { localDigits } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { groupByMonth, monthName, parseYearParam, summarizeRows } from "@/lib/ledger-groups";
import { staticLedgerYearParams } from "@/lib/ledger-static-params";
import { todayCairo } from "@/lib/today";
import { useDict, useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { useLedgerQuery } from "@/store/api";

export function LedgerYearClient() {
  const params = useParams<{ year: string }>();
  const t = useDict();
  const lang = useLang();
  const profile = useRequireProfile();
  const year = parseYearParam(params.year);
  const { data } = useLedgerQuery({ today: todayCairo(), year: year ?? undefined }, { skip: !profile || !year });

  if (!profile || !year) return null;

  const rows = data?.rows ?? [];
  const yearLabel = localDigits(year, lang);
  const summary = summarizeRows(rows);
  const months = groupByMonth(rows).map((m) => ({
    key: m.key,
    label: monthName(year, m.key, lang),
    href: `/ledger/${year}/${m.key}`,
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
        idleContent={
          <LedgerPeriods
            title={t.ledgerMonthsList}
            emptyText={t.ledgerEmptyYear}
            items={months}
            t={t}
            lang={lang}
          />
        }
      />
    </div>
  );
}
