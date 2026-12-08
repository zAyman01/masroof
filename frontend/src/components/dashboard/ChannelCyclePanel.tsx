"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { ChannelTree, type ChannelTreeTransfer } from "@/components/dashboard/ChannelTree";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { RecurringChannelSplitPanel } from "@/components/dashboard/RecurringChannelSplitPanel";
import type { SpendingChannelOption } from "@/components/SpendingChannelPicker";
import { apiFetch } from "@/lib/api";
import { egpTextToPiasters } from "@/lib/drafts";
import type { Dict, Lang } from "@/lib/i18n";
import { formatMoney } from "@masroof/domain/money";

type ChannelCycleReport = {
  channels: Array<{ channelId: number; kindName: string; incomeReceived: number; transfersIn: number; transfersOut: number; expenses: number; remaining: number }>;
  unassigned: { income: number; expenses: number; remaining: number };
};

export function ChannelCyclePanel({ t, lang, today }: { t: Dict; lang: Lang; today: string }) {
  const ids = useId();
  const [channels, setChannels] = useState<SpendingChannelOption[]>([]);
  const [report, setReport] = useState<ChannelCycleReport | null>(null);
  const [transfers, setTransfers] = useState<ChannelTreeTransfer[]>([]);
  const [recoverableIncome, setRecoverableIncome] = useState<Array<{ id: number; date: string; amount: number; merchantNorm: string; note: string }>>([]);
  const [recoverableSourceId, setRecoverableSourceId] = useState("");
  const [incomeReceivingChannelId, setIncomeReceivingChannelId] = useState<number | null>(null);
  const [transferBatchId, setTransferBatchId] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState("");
  const [fromChannelId, setFromChannelId] = useState("");
  const [toChannelId, setToChannelId] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (failureMessage: string = t.saveFailed): Promise<boolean> => {
    try {
      const [channelsRes, cycleRes, transfersRes, recoverableRes] = await Promise.all([
        apiFetch("/api/spending-channels"),
        apiFetch(`/api/spending-channels/cycle?date=${today}`),
        apiFetch(`/api/channel-transfers?date=${today}`),
        apiFetch(`/api/spending-channels/recoverable-income?date=${today}`),
      ]);
      if (!channelsRes.ok || !cycleRes.ok || !transfersRes.ok || !recoverableRes.ok) {
        setError(failureMessage);
        return false;
      }
      const channelSetup = (await channelsRes.json()) as { spendingChannels: SpendingChannelOption[]; incomeReceivingChannelId: number | null };
      const nextChannels = channelSetup.spendingChannels;
      const nextReport = (await cycleRes.json()) as ChannelCycleReport;
      const nextTransfers = ((await transfersRes.json()) as { transfers: ChannelTreeTransfer[] }).transfers;
      const nextRecoverableIncome = ((await recoverableRes.json()) as { income: Array<{ id: number; date: string; amount: number; merchantNorm: string; note: string }> }).income;
      setChannels(nextChannels);
      setReport(nextReport);
      setTransfers(nextTransfers);
      setRecoverableIncome(nextRecoverableIncome);
      setIncomeReceivingChannelId(channelSetup.incomeReceivingChannelId);
      setRecoverableSourceId((current) => current || String(channelSetup.incomeReceivingChannelId ?? nextChannels[0]?.id ?? ""));
      setError(null);
      setFromChannelId((current) => current || String(nextChannels[0]?.id ?? ""));
      setToChannelId((current) => current || String(nextChannels[1]?.id ?? nextChannels[0]?.id ?? ""));
      return true;
    } catch {
      setError(failureMessage);
      return false;
    }
  }, [t, today]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  if (channels.length === 0) {
    return error ? (
      <p role="alert" className="text-sm font-medium text-destructive">
        {error}
      </p>
    ) : null;
  }

  async function recoverIncome(incomeId: number) {
    const sourceChannelId = Number(recoverableSourceId || incomeReceivingChannelId || channels[0]?.id || 0);
    if (!sourceChannelId) {
      setError(t.invalidTransfer);
      return;
    }
    try {
      const result = await apiFetch("/api/spending-channels/recover-income", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ incomeId, sourceChannelId, payCycle: today }),
      });
      if (!result.ok) {
        const payload = (await result.json().catch(() => null)) as { error?: string } | null;
        setError(payload?.error || t.saveFailed);
        return;
      }
      await load();
    } catch {
      setError(t.saveFailed);
    }
  }

  async function addTransfer(event: React.FormEvent) {
    event.preventDefault();
    const piasters = egpTextToPiasters(amount);
    if (piasters === null || !fromChannelId || !toChannelId || fromChannelId === toChannelId || !date) {
      setError(t.invalidTransfer);
      return;
    }
    try {
      const result = await apiFetch("/api/channel-transfers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          date,
          amount: piasters,
          fromChannelId: Number(fromChannelId),
          toChannelId: Number(toChannelId),
          note: note.trim(),
          batchId: transferBatchId,
        }),
      });
      if (!result.ok) {
        const payload = (await result.json().catch(() => null)) as { error?: string } | null;
        setError(payload?.error || t.saveFailed);
        return;
      }
      setAmount("");
      setNote("");
      setTransferBatchId(crypto.randomUUID());
      if (await load(t.channelRefreshFailed)) setError(null);
    } catch {
      setError(t.saveFailed);
    }
  }

  const reportedChannels = new Map((report?.channels ?? []).map((channel) => [channel.channelId, channel]));
  const incomeSourceReport = incomeReceivingChannelId === null ? null : reportedChannels.get(incomeReceivingChannelId);
  const sourceRetained = incomeSourceReport
    ? Math.max(0, incomeSourceReport.incomeReceived + incomeSourceReport.transfersIn - incomeSourceReport.transfersOut)
    : 0;

  return (
    <section className="space-y-5 border-y border-rule py-6 lg:col-span-12" aria-labelledby={`${ids}-title`}>
      <h2 id={`${ids}-title`} className="font-display text-2xl font-bold">
        {t.channelReport}
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-ink-2">
              <th className="p-2 text-start">{t.spendingChannel}</th>
              <th className="p-2 text-end">{t.channelIncome}</th>
              <th className="p-2 text-end">{t.transfersIn}</th>
              <th className="p-2 text-end">{t.transfersOut}</th>
              <th className="p-2 text-end">{t.channelSpending}</th>
              <th className="p-2 text-end">{t.channelRemaining}</th>
            </tr>
          </thead>
          <tbody>
            {channels.map((channel) => {
              const row = reportedChannels.get(channel.id);
              return (
                <tr key={channel.id} className="border-t border-dashed border-rule">
                  <td className="p-2 font-medium">{channel.kindName}</td>
                  <td className="num p-2 text-end">{formatMoney(row?.incomeReceived ?? 0, lang)}</td>
                  <td className="num p-2 text-end">{formatMoney(row?.transfersIn ?? 0, lang)}</td>
                  <td className="num p-2 text-end">{formatMoney(row?.transfersOut ?? 0, lang)}</td>
                  <td className="num p-2 text-end">{formatMoney(row?.expenses ?? 0, lang)}</td>
                  <td className="num p-2 text-end font-semibold">{formatMoney(row?.remaining ?? 0, lang)}</td>
                </tr>
              );
            })}
            {report && (
              <tr className="border-t border-rule">
                <td className="p-2 font-medium">{t.unassigned}</td>
                <td className="num p-2 text-end">{formatMoney(report.unassigned.income, lang)}</td>
                <td className="p-2 text-end">—</td>
                <td className="p-2 text-end">—</td>
                <td className="num p-2 text-end">{formatMoney(report.unassigned.expenses, lang)}</td>
                <td className="num p-2 text-end">{formatMoney(report.unassigned.remaining, lang)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {recoverableIncome.length > 0 && (
        <section className="space-y-3 rounded-lg border border-dashed border-rule p-3" aria-labelledby={`${ids}-recover-title`}>
          <h2 id={`${ids}-recover-title`} className="font-display text-xl font-bold">{t.recoverIncomeSource}</h2>
          <p className="text-sm text-ink-2">{t.recoverIncomeSourceHint}</p>
          <div className="max-w-md space-y-2">
            <Label htmlFor={`${ids}-recover-source`}>{t.incomeReceivingChannel}</Label>
            <NativeSelect id={`${ids}-recover-source`} value={recoverableSourceId} onChange={(e) => setRecoverableSourceId(e.target.value)}>
              {channels.map((channel) => <option key={channel.id} value={channel.id}>{channel.kindName}</option>)}
            </NativeSelect>
          </div>
          <ul className="space-y-2">
            {recoverableIncome.map((income) => (
              <li key={income.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-rule pt-2">
                <span className="text-sm">
                  {formatMoney(income.amount, lang)}
                  {income.merchantNorm || income.note ? ` · ${income.merchantNorm || income.note}` : ""}
                </span>
                <Button type="button" variant="outline" className="h-11" onClick={() => void recoverIncome(income.id)}>{t.assignIncomeSource}</Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ChannelTree
        t={t}
        lang={lang}
        channels={channels}
        transfers={transfers}
        incomeReceivingChannelId={incomeReceivingChannelId}
        sourceRetained={sourceRetained}
      />

      <form onSubmit={(event) => void addTransfer(event)} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-2">
          <Label htmlFor={`${ids}-from`}>{t.transferFrom}</Label>
          <NativeSelect id={`${ids}-from`} value={fromChannelId} onChange={(e) => setFromChannelId(e.target.value)}>
            {channels.map((channel) => (
              <option key={channel.id} value={channel.id}>
                {channel.kindName}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${ids}-to`}>{t.transferTo}</Label>
          <NativeSelect id={`${ids}-to`} value={toChannelId} onChange={(e) => setToChannelId(e.target.value)}>
            {channels.map((channel) => (
              <option key={channel.id} value={channel.id}>
                {channel.kindName}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${ids}-amount`}>{t.amount}</Label>
          <Input id={`${ids}-amount`} className="num h-11" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${ids}-date`}>{t.date}</Label>
          <Input id={`${ids}-date`} type="date" className="num h-11" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="space-y-2 sm:col-span-2 lg:col-span-3">
          <Label htmlFor={`${ids}-note`}>{t.note}</Label>
          <Input id={`${ids}-note`} className="h-11" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <Button type="submit" className="h-11 self-end">
          {t.addChannelTransfer}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      {channels.length > 1 && <RecurringChannelSplitPanel t={t} channels={channels} today={today} onChanged={() => void load()} />}
    </section>
  );
}
