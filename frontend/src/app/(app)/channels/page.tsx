"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChannelTree } from "@/components/dashboard/ChannelTree";
import { ChannelTransferForm } from "@/components/channels/ChannelTransferForm";
import { IncomeSplitPanel } from "@/components/channels/IncomeSplitPanel";
import { LegacyChannelAssign } from "@/components/channels/LegacyChannelAssign";
import { buildChannelTree } from "@/lib/channels";
import { shortDate } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { formatMoney } from "@masroof/domain/money";
import { useDict, useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { useChannelOverviewQuery } from "@/store/api";

const isDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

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
  const requested = isDate(raw) ? raw : undefined;
  const { data: overview } = useChannelOverviewQuery({ date: requested }, { skip: !profile });
  if (!profile || !overview) return null;
  const money = (amount: number) => formatMoney(amount, lang);
  const sourceId = overview.incomeReceivingChannelId;
  const tree = buildChannelTree(overview);
  const routedChannels = overview.channels.filter((channel) => !channel.archived);

  if (overview.channels.length === 0) {
    return (
      <div className="space-y-6">
        <header className="page-head">
          <h1 className="page-title">{t.channels}</h1>
          <p className="page-subtitle">{t.channelsIntro}</p>
        </header>
        <section className="sheet ruled pad-margin space-y-4 py-8">
          <h2 className="font-hand text-3xl text-green">{t.noSpendingChannels}</h2>
          <p className="text-ink-2">{t.noSpendingChannelsBody}</p>
          <Link className="inline-flex h-11 items-center rounded-md border border-rule px-4 font-semibold" href="/setup">
            {t.navSetup}
          </Link>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <header className="page-head">
        <h1 className="page-title">{t.channels}</h1>
        <p className="page-subtitle">{t.channelsIntro}</p>
      </header>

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

      <ChannelTree t={t} lang={lang} overview={overview} />

      {!overview.isCurrent && (
        <p className="font-hand text-lg text-ink-2">{t.pastCycleNote}</p>
      )}

      {overview.savings.channelIds.length > 0 && (
        <p className="font-hand text-xl">
          {t.spentFromSavings} <span className="num font-sans text-base">{money(overview.savings.spentThisCycle)}</span>
        </p>
      )}

      <section className="space-y-3" aria-labelledby="channel-table-title">
        <h2 id="channel-table-title" className="font-display text-2xl font-bold">
          {t.channelReport}
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-ink-2">
                <th className="p-2 text-start">{t.spendingChannel}</th>
                <th className="p-2 text-end">{t.incomeAllocated}</th>
                <th className="p-2 text-end">{t.transfersIn}</th>
                <th className="p-2 text-end">{t.transfersOut}</th>
                <th className="p-2 text-end">{t.channelSpending}</th>
                <th className="p-2 text-end">{t.channelRemaining}</th>
              </tr>
            </thead>
            <tbody>
              {overview.channels.map((channel) => {
                const isSource = channel.channelId === sourceId;
                const shownIncome = isSource ? overview.allocation.sourceRetained : channel.applied;
                const short = !isSource && channel.requested > channel.applied;
                return (
                  <tr key={channel.channelId} className="border-t border-dashed border-rule">
                    <td className="p-2 font-medium">
                      {channel.kindName}
                      {channel.archived && <span className="ms-2 text-xs text-ink-2">{t.archived}</span>}
                      {isSource && <span className="ms-2 text-xs text-green">{t.incomeSourceBadge}</span>}
                    </td>
                    <td className="num p-2 text-end">
                      {money(shownIncome)}
                      {short && <span className="ms-1 block text-xs text-ink-2">{t.requestedAmount} {money(channel.requested)}</span>}
                    </td>
                    <td className="num p-2 text-end">{money(channel.transfersIn)}</td>
                    <td className="num p-2 text-end">{money(channel.transfersOut)}</td>
                    <td className="num p-2 text-end">{money(channel.expenses)}</td>
                    <td className="num p-2 text-end font-semibold">
                      {money(channel.remaining)}
                      {channel.openingBalance > 0 && <span className="ms-1 block text-xs text-ink-2">{t.openingBalance} {money(channel.openingBalance)}</span>}
                    </td>
                  </tr>
                );
              })}
              <tr className="border-t border-rule">
                <td className="p-2 font-medium">{t.unassigned}</td>
                <td className="num p-2 text-end">{money(overview.unassigned.income)}</td>
                <td className="p-2 text-end">–</td>
                <td className="p-2 text-end">–</td>
                <td className="num p-2 text-end">{money(overview.unassigned.expenses)}</td>
                <td className="num p-2 text-end">{money(overview.unassigned.remaining)}</td>
              </tr>
              <tr className="border-t border-rule font-semibold">
                <td className="p-2">{t.total}</td>
                <td className="num p-2 text-end">{money(overview.totals.income)}</td>
                <td className="p-2 text-end">–</td>
                <td className="p-2 text-end">–</td>
                <td className="num p-2 text-end">{money(overview.totals.expenses)}</td>
                <td className="num p-2 text-end">{money(overview.totals.remaining)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {overview.goals.length > 0 && (
        <p className={overview.goalNeed.warning ? "w-fit bg-note px-3 py-2 font-hand text-lg text-note-ink shadow-[var(--shadow-1)]" : "font-hand text-lg text-ink-2"}>
          {fill(t.goalNeedSummary, {
            need: money(overview.goalNeed.totalMonthly),
            available: money(overview.goalNeed.monthlyAvailable),
          })}
        </p>
      )}

      {tree && (
        <div className="grid gap-4 lg:grid-cols-2">
          <IncomeSplitPanel key={JSON.stringify(overview.incomeSplit)} t={t} lang={lang} overview={overview} />
          <ChannelTransferForm t={t} channels={routedChannels} today={overview.today} defaultFromId={sourceId} />
        </div>
      )}

      <LegacyChannelAssign t={t} lang={lang} channels={routedChannels} records={overview.unassignedRecords} />
    </div>
  );
}
