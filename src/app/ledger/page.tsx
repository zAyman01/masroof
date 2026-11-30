import { redirect } from "next/navigation";
import { Ledger } from "@/components/Ledger";
import { getDb } from "@/db/client";
import { ledgerRows } from "@/lib/dashboard";
import { dict } from "@/lib/i18n";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";
import { buildSnapshot } from "@/services/ledger";

export const dynamic = "force-dynamic";

/** Every record in the snapshot (current + completed cycles), each with a `#txn-<id>` anchor for evidence links. */
export default function LedgerPage() {
  const profile = loadProfile();
  if (!profile) redirect("/setup");
  const lang = profile.language;
  const t = dict(lang);
  const s = buildSnapshot(getDb(), profile.id, todayCairo());
  const txns = [...s.current.txns, ...s.past.flatMap((c) => c.txns)];

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold leading-snug sm:text-3xl">{t.recordsTitle}</h1>
        <p className="max-w-prose text-sm text-muted-foreground">{t.recordsIntro}</p>
      </header>
      <Ledger rows={ledgerRows(txns, s.categories)} t={t} lang={lang} title={t.recordsTitle} />
    </div>
  );
}
