"use client";

import { useParams } from "next/navigation";
import { LedgerBreadcrumb, LedgerHeader, LedgerSummaryStrip } from "@/components/LedgerPeriods";
import { LedgerView } from "@/components/LedgerView";
import { localDigits } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { monthName, parseMonthParam, parseYearParam, summarizeRows } from "@/lib/ledger-groups";
import { staticLedgerMonthParams } from "@/lib/ledger-static-params";
import { todayCairo } from "@/lib/today";
import { useDict, useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { useLedgerQuery } from "@/store/api";

export function LedgerMonthClient() {
  const params = useParams<{ year: string; month: string }>();
  const t = useDict();
  const lang = useLang();
  const profile = useRequireProfile();
  const year = parseYearParam(params.year);
  const month = parseMonthParam(params.month);
  const { data } = useLedgerQuery(
    { today: todayCairo(), year: year ?? undefined, month: month ?? undefined },
    { skip: !profile || !year || !month },
  );

  if (!profile || !year || !month) return null;

  const rows = data?.rows ?? [];
  const yearLabel = localDigits(year, lang);
  const monthLabel = monthName(year, month, lang);
  const fullTitle = `${monthLabel} ${yearLabel}`;
  const summary = summarizeRows(rows);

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
      />
    </div>
  );
}
