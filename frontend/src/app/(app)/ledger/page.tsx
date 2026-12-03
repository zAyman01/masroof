import { redirect } from "next/navigation";
import { LedgerHeader, LedgerPeriods, LedgerSummaryStrip } from "@/components/LedgerPeriods";
import { LedgerView } from "@/components/LedgerView";
import { backendFetch } from "@/lib/backend";
import type { LedgerRow } from "@/lib/dashboard";
import { dict, localDigits } from "@/lib/i18n";
import { groupByYear, summarizeRows } from "@/lib/ledger-groups";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";

export const dynamic = "force-dynamic";

export default async function LedgerPage() {
  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const lang = profile.language;
  const t = dict(lang);
  const data = await backendFetch<{ rows: LedgerRow[] }>(`/api/ledger?today=${todayCairo()}`);
  const summary = summarizeRows(data.rows);
  const years = groupByYear(data.rows).map((y) => ({
    key: y.key,
    label: localDigits(y.key, lang),
    href: `/ledger/${y.key}`,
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
        rows={data.rows}
        t={t}
        lang={lang}
        title={t.recordsTitle}
        searchPlaceholder={t.ledgerSearchAll}
        showFilters={false}
        forwardHash
        userId={profile.id}
        idleContent={
          <LedgerPeriods
            title={t.ledgerYearsList}
            emptyText={t.ledgerEmpty}
            items={years}
            t={t}
            lang={lang}
          />
        }
      />
    </div>
  );
}
