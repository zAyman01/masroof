import Link from "next/link";
import { redirect } from "next/navigation";
import { PlusIcon } from "lucide-react";
import { CategoryTotals } from "@/components/CategoryTotals";
import { FixedVariableBar } from "@/components/FixedVariableBar";
import { Ledger } from "@/components/Ledger";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { SafeToSpendCard } from "@/components/SafeToSpendCard";
import type { CategoryTotal } from "@masroof/domain/aggregates";
import type { SafeToSpend } from "@masroof/domain/formulas";
import { backendFetch } from "@/lib/backend";
import type { LedgerRow } from "@/lib/dashboard";
import { dict, shortDate } from "@/lib/i18n";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";

export const dynamic = "force-dynamic";

type DashboardDto = {
  cycle: { start: string; end: string };
  safeToSpend: SafeToSpend;
  categoryTotals: CategoryTotal[];
  ledgerRows: LedgerRow[];
};

export default async function DashboardPage() {
  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const lang = profile.language;
  const t = dict(lang);
  const today = todayCairo();
  const data = await backendFetch<DashboardDto>(`/api/dashboard?today=${today}`);
  const sts = data.safeToSpend;
  const cycleText = `${shortDate(data.cycle.start, lang)} ${t.cycleTo} ${shortDate(data.cycle.end, lang)}`;

  return (
    <div className="space-y-6">
      <header className="flex items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold leading-snug sm:text-3xl">{t.dashboardTitle}</h1>
          <p className="text-sm text-muted-foreground">
            {t.cycle} <span className="num">{cycleText}</span>
          </p>
        </div>
        <Link
          href="/add"
          className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground outline-none transition-colors hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <PlusIcon className="size-4" aria-hidden />
          {t.addEntry}
        </Link>
      </header>

      <InstallPrompt t={t} />
      <SafeToSpendCard s={sts} t={t} lang={lang} />
      <div className="grid gap-6 sm:grid-cols-2">
        <FixedVariableBar fixed={sts.fixed} variable={sts.variable} t={t} lang={lang} />
        <CategoryTotals totals={data.categoryTotals} t={t} lang={lang} />
      </div>
      <Ledger rows={data.ledgerRows} t={t} lang={lang} />
      <Link
        href="/ledger"
        className="inline-flex h-11 items-center rounded-lg px-1 text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {t.viewAllRecords}
      </Link>
    </div>
  );
}
