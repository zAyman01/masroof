import Link from "next/link";
import { PlusIcon } from "lucide-react";
import { CategoryBarsChart } from "@/components/dashboard/CategoryBarsChart";
import { CycleBarsChart } from "@/components/dashboard/CycleBarsChart";
import { DailySpendChart } from "@/components/dashboard/DailySpendChart";
import { SpendVsIncomeChart } from "@/components/dashboard/SpendVsIncomeChart";
import { RecentLedger } from "@/components/dashboard/RecentLedger";
import { NextInstallment } from "@/components/dashboard/NextInstallment";
import { TopInsight } from "@/components/dashboard/TopInsight";
import { Ink } from "@/components/motion/Ink";
import { Settle } from "@/components/motion/Settle";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { SafeToSpendCard } from "@/components/SafeToSpendCard";
import { SpendingChannelSummaryCard } from "@/components/dashboard/SpendingChannelSummaryCard";
import type { Finding } from "@masroof/domain/finding";
import type { Category } from "@masroof/domain/types";
import type { DashboardDto } from "@/lib/dashboard";
import { dict, localDigits, shortDate, type Lang } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { greetingKey, hasHistory, ledgerPageHeader } from "@/lib/ledger-page";
import { cn } from "@/lib/utils";

export type InsightsSlice = { findings: Finding[]; categories: Category[] };

/** A cell of the ledger grid: rules between cells instead of cards. */
const cell = "min-w-0 border-b border-rule py-6 lg:px-6 lg:py-7";
const startRule = "lg:border-s";

/** The dashboard page body for one cycle's data: today's safe-to-spend, the top finding, KPIs, charts and recent records. */
export function DashboardView({ data, insights, name, lang, today, hour, userId }: { data: DashboardDto; insights: InsightsSlice; name: string; lang: Lang; today: string; hour: number; userId?: number }) {
  const t = dict(lang);
  const sts = data.safeToSpend;
  const header = ledgerPageHeader(data.cycle, today, lang);
  const cycleText = `${shortDate(data.cycle.start, lang)} ${t.cycleTo} ${shortDate(data.cycle.end, lang)}`;
  const greeting = fill(t[greetingKey(hour)], { name });
  const finding = insights.findings[0];
  const filled = hasHistory(data);

  return (
    <div>
      <header className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2 border-b-[3px] border-double border-ink pb-3.5">
        <div className="space-y-0.5">
          <p className="num text-sm text-ink-2">
            {fill(t.pageOf, { d: localDigits(header.page, lang), n: localDigits(header.of, lang) })} · {t.cycle} {cycleText}
          </p>
          <h1 className="page-title">{header.title}</h1>
        </div>
        <div className="flex w-full flex-wrap items-center justify-between gap-3 sm:w-auto sm:justify-end">
          <Ink as="p" delay={0.3} className="min-w-0 truncate font-hand text-xl text-blue sm:text-2xl">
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
      <NextInstallment today={today} t={t} lang={lang} />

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

        <SpendingChannelSummaryCard t={t} lang={lang} today={today} />
        <Settle i={0} inView className={cn(cell, "lg:col-span-7 lg:ps-0")}>
          <SpendVsIncomeChart daily={data.daily} income={sts.income} t={t} lang={lang} />
        </Settle>
        <Settle i={1} inView className={cn(cell, startRule, "lg:col-span-5")}>
          <CycleBarsChart history={data.history} t={t} lang={lang} />
        </Settle>
        <Settle i={0} inView className={cn(cell, "lg:col-span-12 lg:px-0")}>
          <DailySpendChart daily={data.daily} sts={sts} t={t} lang={lang} />
        </Settle>
        <Settle i={0} inView className={cn(cell, "lg:col-span-5 lg:ps-0")}>
          <CategoryBarsChart totals={data.categoryTotals} t={t} lang={lang} />
        </Settle>
        <Settle i={1} inView className={cn(cell, startRule, "lg:col-span-7")}>
          <RecentLedger rows={data.ledgerRows} t={t} lang={lang} userId={userId} />
        </Settle>
      </div>
    </div>
  );
}
