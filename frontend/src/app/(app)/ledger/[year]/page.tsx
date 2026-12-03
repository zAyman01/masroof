import { notFound, redirect } from "next/navigation";
import { LedgerBreadcrumb, LedgerHeader, LedgerPeriods, LedgerSummaryStrip } from "@/components/LedgerPeriods";
import { LedgerView } from "@/components/LedgerView";
import { backendFetch } from "@/lib/backend";
import type { LedgerRow } from "@/lib/dashboard";
import { dict, localDigits } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { groupByMonth, monthName, parseYearParam, summarizeRows } from "@/lib/ledger-groups";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";

export const dynamic = "force-dynamic";

export default async function LedgerYearPage({ params }: { params: Promise<{ year: string }> }) {
  const { year: rawYear } = await params;
  const year = parseYearParam(rawYear);
  if (!year) notFound();

  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const lang = profile.language;
  const t = dict(lang);
  const data = await backendFetch<{ rows: LedgerRow[] }>(`/api/ledger?today=${todayCairo()}&year=${year}`);
  const yearLabel = localDigits(year, lang);
  const summary = summarizeRows(data.rows);
  const months = groupByMonth(data.rows).map((m) => ({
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
        rows={data.rows}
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
