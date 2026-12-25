"use client";

import { useParams } from "next/navigation";
import { LedgerBreadcrumb, LedgerHeader } from "@/components/LedgerPeriods";
import { localDigits } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { monthName, parseMonthParam, parseYearParam } from "@/lib/ledger-groups";
import { useDict, useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { LedgerResults } from "../../LedgerResults";

export function LedgerMonthClient() {
  const params = useParams<{ year: string; month: string }>();
  const t = useDict();
  const lang = useLang();
  const profile = useRequireProfile();
  const year = parseYearParam(params.year);
  const month = parseMonthParam(params.month);
  if (!profile || !year || !month) return null;

  const yearLabel = localDigits(year, lang);
  const monthLabel = monthName(year, month, lang);
  const fullTitle = `${monthLabel} ${yearLabel}`;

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
      <LedgerResults
        userId={profile.id}
        year={year}
        month={month}
        title={fullTitle}
        searchPlaceholder={fill(t.ledgerSearchMonth, { month: fullTitle })}
      />
    </div>
  );
}
