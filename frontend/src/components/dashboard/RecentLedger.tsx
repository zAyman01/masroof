import Link from "next/link";
import { Ledger } from "@/components/Ledger";
import type { LedgerRow } from "@/lib/dashboard";
import type { Dict, Lang } from "@/lib/i18n";
import { navDirection } from "@/lib/nav";

const RECENT = 8;

/** The newest records as a ledger page with its total, and a link to the full ledger. */
export function RecentLedger({ rows, t, lang }: { rows: LedgerRow[]; t: Dict; lang: Lang }) {
  const turn = navDirection("/dashboard", "/ledger");
  return (
    <div className="space-y-2">
      <Ledger rows={rows.slice(0, RECENT)} t={t} lang={lang} title={t.recentTitle} total />
      <Link
        href="/ledger"
        transitionTypes={turn ? [turn] : undefined}
        className="inline-flex h-11 items-center rounded-md px-1 text-sm font-semibold text-green underline decoration-margin underline-offset-[6px] outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {t.viewAllRecords}
      </Link>
    </div>
  );
}
