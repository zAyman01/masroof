"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { IncomeSplitEditor, type IncomeSplitMode } from "@/components/IncomeSplitEditor";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { type SpendingChannelOption } from "@/components/SpendingChannelPicker";
import { apiFetch } from "@/lib/api";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import type { Dict } from "@/lib/i18n";

type SplitMode = IncomeSplitMode;
type DestinationDraft = { channelId: number; value: string };
type SavedSplit = {
  sourceChannelId: number;
  mode: SplitMode;
  destinations: Array<{ channelId: number; shareBasisPoints?: number; flatAmount?: number }>;
};
type Proposal = { income: number; transfers: Array<{ channelId: number; amount: number }> };

export function RecurringChannelSplitPanel({ t, channels, today, onChanged }: { t: Dict; channels: SpendingChannelOption[]; today: string; onChanged: () => void }) {
  const ids = useId();
  const [sourceChannelId, setSourceChannelId] = useState(channels[0]?.id ?? 0);
  const [mode, setMode] = useState<SplitMode>("percentage");
  const [destinations, setDestinations] = useState<DestinationDraft[]>([]);
  const [cycleAmounts, setCycleAmounts] = useState<Array<{ channelId: number; value: string }>>([]);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!sourceChannelId) return;
    let cancelled = false;
    (async () => {
      const result = await apiFetch("/api/recurring-channel-splits");
      if (!result.ok || cancelled) return;
      const saved = ((await result.json()) as { recurringChannelSplits: SavedSplit[] }).recurringChannelSplits.find(
        (split) => split.sourceChannelId === sourceChannelId,
      );
      if (!saved || cancelled) return;
      setMode(saved.mode);
      setDestinations(savedDestinations(saved));
    })();
    return () => {
      cancelled = true;
    };
  }, [sourceChannelId]);

  function updateDestination(channelId: number, value: string) {
    setDestinations((rows) => {
      const existing = rows.find((row) => row.channelId === channelId);
      return existing ? rows.map((row) => (row.channelId === channelId ? { ...row, value } : row)) : [...rows, { channelId, value }];
    });
  }

  function splitDestinations(): { channelId: number; shareBasisPoints?: number; flatAmount?: number }[] | null {
    const output = [];
    for (const destination of destinations) {
      if (!destination.channelId || !destination.value.trim()) continue;
      if (mode === "percentage") {
        const percentage = Number(destination.value.replace(",", "."));
        if (!Number.isFinite(percentage) || percentage <= 0) return null;
        output.push({ channelId: destination.channelId, shareBasisPoints: Math.round(percentage * 100) });
      } else {
        const flatAmount = egpTextToPiasters(destination.value);
        if (flatAmount === null) return null;
        output.push({ channelId: destination.channelId, flatAmount });
      }
    }
    return output;
  }

  async function saveRecurring(splitMode: SplitMode = mode, splitDestinationsInput = splitDestinations()) {
    if (!splitDestinationsInput || splitDestinationsInput.length === 0) {
      setError(t.invalidSplit);
      return false;
    }
    const result = await apiFetch("/api/recurring-channel-splits", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourceChannelId, mode: splitMode, destinations: splitDestinationsInput }),
    });
    if (!result.ok) return responseError(result, t.saveFailed, setError);
    setError(null);
    return true;
  }

  async function loadProposal() {
    const result = await apiFetch(`/api/recurring-channel-splits/${sourceChannelId}/proposal?payCycle=${today}`);
    if (!result.ok) return responseError(result, t.saveFailed, setError);
    const nextProposal = (await result.json()) as Proposal;
    setProposal(nextProposal);
    setCycleAmounts(nextProposal.transfers.map((transfer) => ({ channelId: transfer.channelId, value: piastersToEgpText(transfer.amount) })));
    setError(null);
    return true;
  }

  async function confirmCycle() {
    const amounts = [];
    for (const transfer of cycleAmounts) {
      const value = egpTextToPiasters(transfer.value);
      if (value === null) {
        setError(t.invalidSplit);
        return;
      }
      amounts.push({ channelId: transfer.channelId, amount: value });
    }
    const result = await apiFetch(`/api/recurring-channel-splits/${sourceChannelId}/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payCycle: today, amounts }),
    });
    if (!result.ok) return responseError(result, t.saveFailed, setError);
    setError(null);
    onChanged();
  }

  async function saveCycleAsRecurring() {
    const amounts = [];
    for (const transfer of cycleAmounts) {
      const amount = egpTextToPiasters(transfer.value);
      if (amount === null) return setError(t.invalidSplit);
      amounts.push({ channelId: transfer.channelId, amount });
    }
    const recurringDestinations =
      mode === "flat_amount"
        ? amounts.map((transfer) => ({ channelId: transfer.channelId, flatAmount: transfer.amount }))
        : percentageDestinations(amounts, proposal?.income ?? 0);
    if (!recurringDestinations) return setError(t.invalidSplit);
    if (await saveRecurring(mode, recurringDestinations)) setError(null);
  }

  return (
    <details className="rounded-lg border border-rule p-3">
      <summary className="cursor-pointer text-sm font-semibold">{t.recurringSplit}</summary>
      <div className="mt-4">
        <IncomeSplitEditor
          t={t}
          channels={channels.map((channel) => ({ key: String(channel.id), kindName: channel.kindName }))}
          sourceKey={String(sourceChannelId)}
          mode={mode}
          destinations={destinations.map((destination) => ({ key: String(destination.channelId), value: destination.value }))}
          error={error}
          onSourceChange={(key) => { setSourceChannelId(Number(key)); setDestinations([]); }}
          onModeChange={setMode}
          onDestinationChange={(key, value) => updateDestination(Number(key), value)}
          onSave={() => void saveRecurring()}
          onReview={() => void loadProposal()}
        />
      </div>

      {cycleAmounts.length > 0 && (
        <div className="mt-4 space-y-3 border-t border-dashed border-rule pt-4">
          <h3 className="font-semibold">{t.thisCycle}</h3>
          {cycleAmounts.map((transfer) => (
            <div key={transfer.channelId} className="grid grid-cols-[1fr_8rem] items-end gap-2">
              <Label htmlFor={`${ids}-cycle-${transfer.channelId}`}>{channelName(channels, transfer.channelId)}</Label>
              <Input
                id={`${ids}-cycle-${transfer.channelId}`}
                className="num h-11"
                inputMode="decimal"
                value={transfer.value}
                onChange={(e) => setCycleAmounts((rows) => rows.map((row) => (row.channelId === transfer.channelId ? { ...row, value: e.target.value } : row)))}
              />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="h-11" onClick={() => void confirmCycle()}>{t.confirm}</Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => void saveCycleAsRecurring()}>{t.saveChangesAsRecurring}</Button>
          </div>
        </div>
      )}
    </details>
  );
}

function savedDestinations(split: SavedSplit): DestinationDraft[] {
  return split.destinations.map((destination) => ({
    channelId: destination.channelId,
    value: split.mode === "percentage" ? String((destination.shareBasisPoints ?? 0) / 100) : piastersToEgpText(destination.flatAmount ?? 0),
  }));
}

function percentageDestinations(amounts: Array<{ channelId: number; amount: number }>, income: number) {
  if (income <= 0) return null;
  const output = amounts.map((transfer) => ({ channelId: transfer.channelId, shareBasisPoints: Math.round((transfer.amount * 10_000) / income) }));
  if (output.some((destination) => destination.shareBasisPoints <= 0) || sum(output.map((destination) => destination.shareBasisPoints)) > 10_000) return null;
  return output;
}

function channelName(channels: SpendingChannelOption[], id: number): string {
  return channels.find((channel) => channel.id === id)?.kindName ?? String(id);
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

async function responseError(result: Response, fallback: string, setError: (message: string) => void): Promise<false> {
  const payload = (await result.json().catch(() => null)) as { error?: string } | null;
  setError(payload?.error || fallback);
  return false;
}
