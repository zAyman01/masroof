"use client";

import { useParams } from "next/navigation";
import { LedgerBreadcrumb, LedgerHeader } from "@/components/LedgerPeriods";
import { localDigits } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { parseYearParam } from "@/lib/ledger-groups";
import { useDict, useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { LedgerResults } from "../LedgerResults";

export function LedgerYearClient() {
  const params = useParams<{ year: string }>();
  const t = useDict();
  const lang = useLang();
  const profile = useRequireProfile();
  const year = parseYearParam(params.year);
  if (!profile || !year) return null;

  const yearLabel = localDigits(year, lang);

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
      <LedgerResults
        userId={profile.id}
        year={year}
        title={yearLabel}
        searchPlaceholder={fill(t.ledgerSearchYear, { year: yearLabel })}
      />
    </div>
  );
}
