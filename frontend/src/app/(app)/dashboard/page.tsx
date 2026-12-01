import Link from "next/link";
import { redirect } from "next/navigation";
import { PlusIcon } from "lucide-react";
import { CategoryBarsChart } from "@/components/dashboard/CategoryBarsChart";
import { CycleBarsChart } from "@/components/dashboard/CycleBarsChart";
import { KpiTile } from "@/components/dashboard/KpiTile";
import { RecentLedger } from "@/components/dashboard/RecentLedger";
import { Reveal } from "@/components/dashboard/Reveal";
import { SpendVsIncomeChart } from "@/components/dashboard/SpendVsIncomeChart";
import { TopInsight } from "@/components/dashboard/TopInsight";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { SafeToSpendCard } from "@/components/SafeToSpendCard";
import type { Finding } from "@masroof/domain/finding";
import { formatMoney } from "@masroof/domain/money";
import type { Category } from "@masroof/domain/types";
import { backendFetch } from "@/lib/backend";
import type { DashboardDto } from "@/lib/dashboard";
import { dict, shortDate } from "@/lib/i18n";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";

export const dynamic = "force-dynamic";

type InsightsSlice = { findings: Finding[]; categories: Category[] };

export default async function DashboardPage() {
  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const lang = profile.language;
  const t = dict(lang);
  const today = todayCairo();
  const [data, insights] = await Promise.all([
    backendFetch<DashboardDto>(`/api/dashboard?today=${today}`),
    backendFetch<InsightsSlice>(`/api/insights?today=${today}`).catch((): InsightsSlice => ({ findings: [], categories: [] })),
  ]);
  const sts = data.safeToSpend;
  const cycleText = `${shortDate(data.cycle.start, lang)} ${t.cycleTo} ${shortDate(data.cycle.end, lang)}`;
  const money = (v: number) => formatMoney(v, lang);
  const trend = (pick: (h: DashboardDto["history"][number]) => number) => data.history.map(pick);
  const kpis = [
    { label: t.income, value: money(sts.income), trend: trend((h) => h.income) },
    { label: t.fixed, value: money(sts.fixed), trend: trend((h) => h.fixed) },
    { label: t.variable, value: money(sts.variable), trend: trend((h) => h.variable) },
    { label: t.available, value: money(sts.available), trend: trend((h) => h.net), tone: sts.available < 0 ? ("over" as const) : undefined },
  ];
  let i = 0;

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
          href="/ask"
          className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground outline-none transition-colors hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <PlusIcon className="size-4" aria-hidden />
          {t.addEntry}
        </Link>
      </header>

      <InstallPrompt t={t} />
      <Reveal i={i++}>
        <SafeToSpendCard s={sts} t={t} lang={lang} burn={data.daily.points.map((p) => p.spendTotal)} />
      </Reveal>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <Reveal key={k.label} i={i++}>
            <KpiTile {...k} />
          </Reveal>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Reveal i={i++} className="lg:col-span-2">
          <SpendVsIncomeChart daily={data.daily} income={sts.income} t={t} lang={lang} />
        </Reveal>
        <Reveal i={i++}>
          <CycleBarsChart history={data.history} t={t} lang={lang} />
        </Reveal>
        <Reveal i={i++}>
          <CategoryBarsChart totals={data.categoryTotals} t={t} lang={lang} />
        </Reveal>
      </div>
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Reveal i={i++}>
          <RecentLedger rows={data.ledgerRows} t={t} lang={lang} />
        </Reveal>
        <Reveal i={i++}>
          <TopInsight finding={insights.findings[0]} categories={insights.categories} t={t} lang={lang} />
        </Reveal>
      </div>
    </div>
  );
}
