import Link from "next/link";
import { Ledger } from "@/components/Ledger";
import type { LedgerRow } from "@/lib/dashboard";
import type { Dict, Lang } from "@/lib/i18n";

const RECENT = 8;

/** The newest records with a link to the full ledger. */
export function RecentLedger({ rows, t, lang }: { rows: LedgerRow[]; t: Dict; lang: Lang }) {
  return (
    <div className="space-y-2">
      <Ledger rows={rows.slice(0, RECENT)} t={t} lang={lang} title={t.recentTitle} />
      <Link
        href="/ledger"
        className="inline-flex h-11 items-center rounded-lg px-1 text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {t.viewAllRecords}
      </Link>
    </div>
  );
}
