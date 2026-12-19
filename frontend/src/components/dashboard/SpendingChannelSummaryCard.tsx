"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useState } from "react";
import { Settle } from "@/components/motion/Settle";
import { NativeSelect } from "@/components/ui/native-select";
import type { SpendingChannelOption } from "@/components/SpendingChannelPicker";
import { apiFetch } from "@/lib/api";
import type { Dict, Lang } from "@/lib/i18n";
import { formatMoney } from "@masroof/domain/money";

export type Metric = "remaining" | "income" | "spending" | "transfers";
type ChannelFilter = "all" | "unassigned" | number;
type ChannelRow = { channelId: number; kindName: string; incomeReceived: number; transfersIn: number; transfersOut: number; expenses: number; remaining: number };
type UnassignedRow = { income: number; expenses: number; remaining: number };
type ChannelCycleReport = { channels: ChannelRow[]; unassigned: UnassignedRow };
export type SummaryRow = { key: string; name: string; income: number; spending: number; remaining: number; transfers: number; unassigned?: boolean };

export function SpendingChannelSummaryCard({ t, lang, today }: { t: Dict; lang: Lang; today: string }) {
  const ids = useId();
  const [channels, setChannels] = useState<SpendingChannelOption[]>([]);
  const [report, setReport] = useState<ChannelCycleReport | null>(null);
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("all");
  const [metric, setMetric] = useState<Metric>("remaining");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [channelsRes, cycleRes] = await Promise.all([apiFetch("/api/spending-channels"), apiFetch(`/api/spending-channels/cycle?date=${today}`)]);
      if (!channelsRes.ok || !cycleRes.ok) {
        setError(t.saveFailed);
        return;
      }
      setChannels(((await channelsRes.json()) as { spendingChannels: SpendingChannelOption[] }).spendingChannels);
      setReport((await cycleRes.json()) as ChannelCycleReport);
      setError(null);
    } catch {
      setError(t.saveFailed);
    }
  }, [t, today]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  if (channels.length === 0) {
    return error ? (
      <Settle className="lg:col-span-12">
        <p role="alert" className="text-sm font-medium text-destructive">{error}</p>
      </Settle>
    ) : null;
  }

  const channelRows: SummaryRow[] = (report?.channels ?? [])
    .filter((row) => channels.some((channel) => channel.id === row.channelId))
    .map((row) => ({
      key: String(row.channelId),
      name: row.kindName,
      income: row.incomeReceived,
      spending: row.expenses,
      remaining: row.remaining,
      transfers: row.transfersIn + row.transfersOut,
    }));
  const unassignedRow: SummaryRow = {
    key: "unassigned",
    name: t.unassigned,
    income: report?.unassigned.income ?? 0,
    spending: report?.unassigned.expenses ?? 0,
    remaining: report?.unassigned.remaining ?? 0,
    transfers: 0,
    unassigned: true,
  };
  const allRows = [...channelRows, ...(report ? [unassignedRow] : [])];
  const filteredRows = allRows.filter((row) => channelFilter === "all" || row.key === String(channelFilter));
  const filteredTotal = filteredRows.reduce((total, row) => total + metricValue(row, metric), 0);

  return (
    <Settle i={0} className="lg:col-span-12">
      <section className="space-y-4" aria-labelledby={`${ids}-title`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`${ids}-title`} className="font-display text-2xl font-bold">{t.channelReport}</h2>
        <Link href="/channels" className="inline-flex min-h-11 items-center font-semibold text-green">{t.viewChannels}</Link>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label className="text-xs font-bold text-ink-2" htmlFor={`${ids}-channel-filter`}>{t.channelFilter}</label>
          <NativeSelect id={`${ids}-channel-filter`} value={String(channelFilter)} onChange={(e) => setChannelFilter(channelFilterValue(e.target.value))}>
            <option value="all">{t.filterAll}</option>
            {channels.map((channel) => <option key={channel.id} value={channel.id}>{channel.kindName}</option>)}
            <option value="unassigned">{t.unassigned}</option>
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-bold text-ink-2" htmlFor={`${ids}-metric-filter`}>{t.metricFilter}</label>
          <NativeSelect id={`${ids}-metric-filter`} value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
            <option value="remaining">{t.channelRemaining}</option>
            <option value="income">{t.channelIncome}</option>
            <option value="spending">{t.channelSpending}</option>
            <option value="transfers">{t.transfers}</option>
          </NativeSelect>
        </div>
      </div>

      <div className="divide-y divide-dashed divide-rule border-y border-dashed border-rule">
        {filteredRows.map((row) => (
          <div key={row.key} className="flex items-center justify-between gap-4 py-3">
            <span className="min-w-0 truncate font-medium">{row.name}</span>
            <span className="num shrink-0 whitespace-nowrap font-display text-lg font-bold">{formatMoney(metricValue(row, metric), lang)}</span>
          </div>
        ))}
      </div>
      <p className="text-xs text-ink-2">{t.channelSummaryTotal} {formatMoney(filteredTotal, lang)}</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </section>
    </Settle>
  );
}

export function channelFilterValue(value: string): ChannelFilter {
  if (value === "all" || value === "unassigned") return value;
  return Number(value);
}

export function metricValue(row: SummaryRow, metric: Metric): number {
  if (metric === "income") return row.income;
  if (metric === "spending") return row.spending;
  if (metric === "transfers") return row.transfers;
  return row.remaining;
}
