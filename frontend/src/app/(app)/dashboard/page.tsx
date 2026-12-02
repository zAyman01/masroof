import Link from "next/link";
import { redirect } from "next/navigation";
import { PlusIcon } from "lucide-react";
import { CategoryBarsChart } from "@/components/dashboard/CategoryBarsChart";
import { CycleBarsChart } from "@/components/dashboard/CycleBarsChart";
import { KpiTile } from "@/components/dashboard/KpiTile";
import { RecentLedger } from "@/components/dashboard/RecentLedger";
import { SpendVsIncomeChart } from "@/components/dashboard/SpendVsIncomeChart";
import { TopInsight } from "@/components/dashboard/TopInsight";
import { Ink } from "@/components/motion/Ink";
import { Settle } from "@/components/motion/Settle";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { SafeToSpendCard } from "@/components/SafeToSpendCard";
import type { Finding } from "@masroof/domain/finding";
import type { Category } from "@masroof/domain/types";
import { backendFetch } from "@/lib/backend";
import type { DashboardDto } from "@/lib/dashboard";
import { dict, localDigits, shortDate } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { greetingKey, hasHistory, ledgerPageHeader } from "@/lib/ledger-page";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type InsightsSlice = { findings: Finding[]; categories: Category[] };

const CAIRO_HOUR = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "numeric", hourCycle: "h23" });

/** A cell of the ledger grid: rules between cells instead of cards. */
const cell = "min-w-0 border-b border-rule py-6 lg:px-6 lg:py-7";
const startRule = "lg:border-s";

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
  const header = ledgerPageHeader(data.cycle, today, lang);
  const cycleText = `${shortDate(data.cycle.start, lang)} ${t.cycleTo} ${shortDate(data.cycle.end, lang)}`;
  const greeting = fill(t[greetingKey(Number(CAIRO_HOUR.format(new Date())))], { name: profile.name });
  const trend = (pick: (h: DashboardDto["history"][number]) => number) => data.history.map(pick);
  const kpis = [
    { label: t.income, value: sts.income, trend: trend((h) => h.income) },
    { label: t.fixed, value: sts.fixed, trend: trend((h) => h.fixed) },
    { label: t.variable, value: sts.variable, trend: trend((h) => h.variable) },
    { label: t.available, value: sts.available, trend: trend((h) => h.net), tone: sts.available < 0 ? ("over" as const) : undefined },
  ];
  const finding = insights.findings[0];
  const filled = hasHistory(data);

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2 border-b-[3px] border-double border-ink pb-3">
        <div className="space-y-0.5">
          <p className="num text-sm text-ink-2">
            {fill(t.pageOf, { d: localDigits(header.page, lang), n: localDigits(header.of, lang) })} · {t.cycle} {cycleText}
          </p>
          <h1 className="font-display text-[clamp(1.875rem,4.8vw,3.125rem)] leading-tight font-bold">{header.title}</h1>
        </div>
        <div className="flex items-center gap-4">
          <Ink as="p" delay={0.3} className="font-hand text-2xl text-blue">
            {greeting}
          </Ink>
          <Link
            href="/ask"
            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-md bg-green px-4 text-sm font-bold text-paper shadow-[0_3px_0_color-mix(in_srgb,var(--green)_55%,#000)] outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px motion-reduce:transition-none"
          >
            <PlusIcon className="size-4" aria-hidden />
            {t.addEntry}
          </Link>
        </div>
      </header>

      <InstallPrompt t={t} />

      <div className="grid grid-cols-1 lg:grid-cols-12">
        <Settle i={0} className={cn(cell, "lg:ps-0", finding ? "lg:col-span-7" : "lg:col-span-12")}>
          <SafeToSpendCard s={sts} t={t} lang={lang} />
        </Settle>
        {finding && (
          <div className={cn(cell, startRule, "lg:col-span-5")}>
            <TopInsight finding={finding} categories={insights.categories} t={t} lang={lang} />
          </div>
        )}

        {!filled && (
          <Settle i={1} className={cn(cell, "ruled pad-margin lg:col-span-12")}>
            <h2 className="font-hand text-3xl text-green">{t.emptyLedger}</h2>
            <p className="mt-2 max-w-prose text-ink-2">{t.emptyLedgerBody}</p>
            <Link
              href="/ask"
              className="mt-4 inline-flex h-12 items-center gap-2 rounded-md bg-green px-6 font-bold text-paper shadow-[0_3px_0_color-mix(in_srgb,var(--green)_55%,#000)] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <PlusIcon className="size-4" aria-hidden />
              {t.addEntry}
            </Link>
          </Settle>
        )}

        <Settle i={1} className={cn(cell, "lg:col-span-12 lg:ps-0")}>
          <div className="grid grid-cols-2 gap-y-4 sm:grid-cols-4">
            {kpis.map((k, i) => (
              <div key={k.label} className={cn("px-4 [&:nth-child(odd)]:ps-0 sm:[&:nth-child(odd)]:ps-4 sm:first:ps-0", i % 2 === 1 && "border-s border-rule", i === 2 && "sm:border-s sm:border-rule")}>
                <KpiTile {...k} lang={lang} i={i} />
              </div>
            ))}
          </div>
        </Settle>

        <Settle i={2} className={cn(cell, "lg:col-span-8 lg:ps-0")}>
          <SpendVsIncomeChart daily={data.daily} income={sts.income} t={t} lang={lang} />
        </Settle>
        <Settle i={3} className={cn(cell, startRule, "lg:col-span-4")}>
          <CycleBarsChart history={data.history} t={t} lang={lang} />
        </Settle>
        <Settle i={4} className={cn(cell, "lg:col-span-5 lg:ps-0")}>
          <CategoryBarsChart totals={data.categoryTotals} t={t} lang={lang} />
        </Settle>
        <Settle i={5} className={cn(cell, startRule, "lg:col-span-7")}>
          <RecentLedger rows={data.ledgerRows} t={t} lang={lang} />
        </Settle>
      </div>
    </div>
  );
}
