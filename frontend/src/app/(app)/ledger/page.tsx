import { redirect } from "next/navigation";
import { LedgerView } from "@/components/LedgerView";
import { backendFetch } from "@/lib/backend";
import type { LedgerRow } from "@/lib/dashboard";
import { dict } from "@/lib/i18n";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";

export const dynamic = "force-dynamic";

export default async function LedgerPage() {
  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const lang = profile.language;
  const t = dict(lang);
  const data = await backendFetch<{ rows: LedgerRow[] }>(`/api/ledger?today=${todayCairo()}`);

  return (
    <div className="space-y-6">
      <header className="space-y-2 border-b-[3px] border-double border-ink pb-3">
        <h1 className="font-display text-[clamp(1.875rem,4.8vw,2.75rem)] leading-tight font-bold">{t.recordsTitle}</h1>
        <p className="max-w-prose text-ink-2">{t.recordsIntro}</p>
      </header>
      <LedgerView rows={data.rows} t={t} lang={lang} title={t.recordsTitle} />
    </div>
  );
}
