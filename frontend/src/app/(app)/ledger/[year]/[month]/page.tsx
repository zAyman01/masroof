import { notFound, redirect } from "next/navigation";
import { LedgerBreadcrumb, LedgerHeader, LedgerSummaryStrip } from "@/components/LedgerPeriods";
import { LedgerView } from "@/components/LedgerView";
import { backendFetch } from "@/lib/backend";
import type { LedgerRow } from "@/lib/dashboard";
import { dict, localDigits } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { monthName, parseMonthParam, parseYearParam, summarizeRows } from "@/lib/ledger-groups";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";

export const dynamic = "force-dynamic";

export default async function LedgerMonthPage({
  params,
}: {
  params: Promise<{ year: string; month: string }>;
}) {
  const { year: rawYear, month: rawMonth } = await params;
  const year = parseYearParam(rawYear);
  const month = parseMonthParam(rawMonth);
  if (!year || !month) notFound();

  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const lang = profile.language;
  const t = dict(lang);
  const data = await backendFetch<{ rows: LedgerRow[] }>(
    `/api/ledger?today=${todayCairo()}&year=${year}&month=${month}`,
  );
  const yearLabel = localDigits(year, lang);
  const monthLabel = monthName(year, month, lang);
  const fullTitle = `${monthLabel} ${yearLabel}`;
  const summary = summarizeRows(data.rows);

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
        rows={data.rows}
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
