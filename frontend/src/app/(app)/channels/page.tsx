"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CycleIncomeSummary } from "@/components/channels/CycleIncomeSummary";
import { ChannelManager } from "@/components/channels/ChannelManager";
import { ChannelReport } from "@/components/channels/ChannelReport";
import { ChannelTransferForm } from "@/components/channels/ChannelTransferForm";
import { FixedCostsPanel } from "@/components/channels/FixedCostsPanel";
import { LegacyChannelAssign } from "@/components/channels/LegacyChannelAssign";
import { ChannelTree } from "@/components/dashboard/ChannelTree";
import { LoadCard, LoadErrorCard } from "@/components/LoadCard";
import { buildChannelTree, type ChannelOverview } from "@/lib/channels";
import { shortDate } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { formatMoney } from "@masroof/domain/money";
import { useDict, useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { cn } from "@/lib/utils";
import { useChannelOverviewQuery } from "@/store/api";

const isDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

const VIEWS = [
  { value: "overview", labelKey: "viewOverview" },
  { value: "manage", labelKey: "viewManage" },
  { value: "fixed", labelKey: "viewFixedCosts" },
] as const;

type View = (typeof VIEWS)[number]["value"];

export default function ChannelsPage() {
  // useSearchParams needs a Suspense boundary in a prerendered route.
  return (
    <Suspense fallback={null}>
      <ChannelsInner />
    </Suspense>
  );
}

function ChannelsInner() {
  const profile = useRequireProfile();
  const lang = useLang();
  const t = useDict();
  const searchParams = useSearchParams();
  const raw = searchParams.get("date");
  const viewParam = searchParams.get("view");
  const view: View = viewParam === "manage" || viewParam === "fixed" ? viewParam : "overview";
  const requested = view === "overview" && isDate(raw) ? raw : undefined;
  const { currentData: overview, isError, isFetching, refetch } = useChannelOverviewQuery({ date: requested }, { skip: !profile });
  if (!profile) return null;

  return (
    <div className="space-y-6">
      <header className="page-head">
        <h1 className="page-title">{t.channels}</h1>
        <p className="page-subtitle">{t.channelsIntro}</p>
      </header>

      <nav aria-label={t.channelsViews} className="grid grid-cols-3 gap-1 rounded-lg border border-rule p-1">
        {VIEWS.map((item) => (
          <Link
            key={item.value}
            href={item.value === "overview" ? "/channels" : `/channels?view=${item.value}`}
            aria-current={view === item.value ? "page" : undefined}
            className={cn(
              "flex min-h-11 items-center justify-center rounded-md px-1 text-center text-xs leading-tight font-medium text-ink-2 sm:px-2 sm:text-sm",
              "aria-[current=page]:bg-green-soft aria-[current=page]:font-bold aria-[current=page]:text-green",
            )}
          >
            {t[item.labelKey]}
          </Link>
        ))}
      </nav>

      {!overview ? (
        isError && !isFetching ? (
          <LoadErrorCard message={t.loadFailed} retryLabel={t.retry} onRetry={() => void refetch()} />
        ) : (
          <LoadCard label={t.loadingChannels} />
        )
      ) : view === "manage" ? (
        <ChannelManager t={t} lang={lang} overview={overview} />
      ) : view === "fixed" ? (
        <FixedCostsPanel t={t} lang={lang} />
      ) : (
        <ChannelsOverview t={t} lang={lang} overview={overview} requested={requested} />
      )}
    </div>
  );
}

function ChannelsOverview({
  t,
  lang,
  overview,
  requested,
}: {
  t: ReturnType<typeof useDict>;
  lang: ReturnType<typeof useLang>;
  overview: ChannelOverview;
  requested: string | undefined;
}) {
  const money = (amount: number) => formatMoney(amount, lang);
  const sourceId = overview.incomeReceivingChannelId;
  const tree = buildChannelTree(overview);
  const routedChannels = overview.channels.filter((channel) => !channel.archived);

  if (overview.channels.length === 0) {
    return (
      <section className="sheet ruled pad-margin space-y-4 py-8">
        <h2 className="font-hand text-3xl text-green">{t.noSpendingChannels}</h2>
        <p className="text-ink-2">{t.noSpendingChannelsBody}</p>
        <Link className="inline-flex h-11 items-center rounded-md border border-rule px-4 font-semibold" href="/channels?view=manage">
          {t.addChannel}
        </Link>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      {overview.cycles.length > 1 && (
        <nav aria-label={t.payCycle} className="flex flex-wrap items-center gap-2">
          <span className="kicker text-sm">{t.payCycle}</span>
          <Link
            href="/channels"
            aria-current={requested === undefined ? "page" : undefined}
            className="rounded-full border border-rule px-3 py-1 text-sm aria-[current=page]:border-green aria-[current=page]:bg-green-soft aria-[current=page]:text-green"
          >
            {t.currentCycle}
          </Link>
          {overview.cycles.slice(1).map((cycle) => {
            const selected = overview.payCycle.start === cycle.start;
            return (
              <Link
                key={cycle.start}
                href={`/channels?date=${cycle.start}`}
                aria-current={selected ? "page" : undefined}
                className="num rounded-full border border-rule px-3 py-1 text-sm aria-[current=page]:border-green aria-[current=page]:bg-green-soft aria-[current=page]:text-green"
              >
                {shortDate(cycle.start, lang)} – {shortDate(cycle.end, lang)}
              </Link>
            );
          })}
        </nav>
      )}

      <CycleIncomeSummary t={t} lang={lang} overview={overview} />
      <ChannelTree t={t} lang={lang} overview={overview} />

      {!overview.isCurrent && <p className="font-hand text-lg text-ink-2">{t.pastCycleNote}</p>}

      {overview.savings.channelIds.length > 0 && (
        <p className="font-hand text-xl">
          {t.spentFromSavings} <span className="num font-sans text-base">{money(overview.savings.spentThisCycle)}</span>
        </p>
      )}

      <ChannelReport t={t} lang={lang} overview={overview} />

      {overview.goals.length > 0 && (
        <p className={overview.goalNeed.warning ? "w-fit bg-note px-3 py-2 font-hand text-lg text-note-ink shadow-[var(--shadow-1)]" : "font-hand text-lg text-ink-2"}>
          {fill(t.goalNeedSummary, {
            need: money(overview.goalNeed.totalMonthly),
            available: money(overview.goalNeed.monthlyAvailable),
          })}
        </p>
      )}

      {overview.isCurrent && tree && (
        <ChannelTransferForm t={t} channels={routedChannels} today={overview.today} defaultFromId={sourceId} />
      )}

      {overview.isCurrent && (
        <LegacyChannelAssign t={t} lang={lang} channels={routedChannels} records={overview.unassignedRecords} />
      )}
    </div>
  );
}
