"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { ChannelOverview } from "@/lib/channels";
import { apiFetch } from "@/lib/api";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import { formatMoney } from "@masroof/domain/money";
import { type Dict, type Lang } from "@/lib/i18n";
import type { IncomeSplitDestination, IncomeSplitMode } from "@/components/IncomeSplitEditor";

/**
 * The same Income Split rule /setup saved, edited from /channels. The source is the Income Receiving
 * Channel; saving re-derives the current cycle's allocation and rejects a split that would overdraw it.
 */
export function IncomeSplitPanel({ t, lang, overview }: { t: Dict; lang: Lang; overview: ChannelOverview }) {
  const router = useRouter();
  const sourceId = overview.incomeReceivingChannelId;
  const active = overview.channels.filter((channel) => !channel.archived && channel.channelId !== sourceId);
  const saved = overview.incomeSplit;
  const [mode, setMode] = useState<IncomeSplitMode>(saved?.mode ?? "percentage");
  const [destinations, setDestinations] = useState<IncomeSplitDestination[]>(() =>
    (saved?.destinations ?? []).map((destination) => ({
      key: String(destination.channelId),
      value:
        saved?.mode === "percentage"
          ? String((destination.shareBasisPoints ?? 0) / 100)
          : piastersToEgpText(destination.flatAmount ?? 0),
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (sourceId === null) return null;

  function updateDestination(key: string, value: string) {
    setDestinations((rows) => {
      const existing = rows.find((row) => row.key === key);
      return existing ? rows.map((row) => (row.key === key ? { ...row, value } : row)) : [...rows, { key, value }];
    });
  }

  function buildDestinations(): Array<{ channelId: number; shareBasisPoints?: number; flatAmount?: number }> | null {
    const output: Array<{ channelId: number; shareBasisPoints?: number; flatAmount?: number }> = [];
    for (const destination of destinations) {
      if (!destination.value.trim()) continue;
      if (mode === "percentage") {
        const percentage = Number(destination.value.replace(",", "."));
        if (!Number.isFinite(percentage) || percentage <= 0) return null;
        output.push({ channelId: Number(destination.key), shareBasisPoints: Math.round(percentage * 100) });
      } else {
        const flatAmount = egpTextToPiasters(destination.value);
        if (flatAmount === null) return null;
        output.push({ channelId: Number(destination.key), flatAmount });
      }
    }
    return output.length > 0 ? output : null;
  }

  function currentValue(channelId: number): string {
    return destinations.find((destination) => destination.key === String(channelId))?.value ?? "";
  }

  function appliedFor(channelId: number): number {
    return overview.channels.find((channel) => channel.channelId === channelId)?.applied ?? 0;
  }

  async function save() {
    const built = buildDestinations();
    if (!built) {
      setError(t.invalidSplit);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch("/api/recurring-channel-splits", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sourceChannelId: sourceId, mode, destinations: built }),
      });
      if (!result.ok) {
        setError(await responseError(result, t.saveFailed));
        return;
      }
      router.refresh();
    } catch {
      setError(t.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch(`/api/recurring-channel-splits/${sourceId}`, { method: "DELETE" });
      if (!result.ok && result.status !== 404) {
        setError(await responseError(result, t.saveFailed));
        return;
      }
      setDestinations([]);
      router.refresh();
    } catch {
      setError(t.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="rounded-lg border border-dashed border-rule p-4" open={saved === null}>
      <summary className="cursor-pointer font-display text-xl font-bold">{t.incomeSplit}</summary>
      <p className="mt-1 text-sm text-ink-2">{t.incomeSplitHint}</p>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="income-split-source">{t.incomeReceivingChannel}</Label>
          <NativeSelect id="income-split-source" value={String(sourceId)} disabled>
            <option value={sourceId}>{overview.channels.find((channel) => channel.channelId === sourceId)?.kindName ?? ""}</option>
          </NativeSelect>
          <p className="text-xs text-ink-2">{t.incomeSourceEditHint}</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="income-split-mode">{t.recurringSplitMode}</Label>
          <NativeSelect id="income-split-mode" value={mode} onChange={(e) => setMode(e.target.value as IncomeSplitMode)}>
            <option value="percentage">{t.percentageMode}</option>
            <option value="flat_amount">{t.flatAmountMode}</option>
          </NativeSelect>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        {active.map((channel) => {
          const applied = appliedFor(channel.channelId);
          return (
            <div key={channel.channelId} className="grid grid-cols-[1fr_8rem] items-end gap-2">
              <Label htmlFor={`income-split-${channel.channelId}`}>
                {channel.kindName}
                {applied > 0 && <span className="num ms-2 text-xs text-ink-2">{formatMoney(applied, lang)}</span>}
              </Label>
              <Input
                id={`income-split-${channel.channelId}`}
                className="num h-11"
                inputMode="decimal"
                placeholder={mode === "percentage" ? "25" : t.placeholderAmount}
                value={currentValue(channel.channelId)}
                onChange={(e) => updateDestination(String(channel.channelId), e.target.value)}
              />
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-ink-2">{mode === "percentage" ? t.percentageHint : t.flatAmountHint}</p>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" className="h-11" disabled={busy} aria-busy={busy} onClick={() => void save()}>
          {t.saveRecurring}
        </Button>
        {saved !== null && (
          <Button type="button" variant="ghost" className="h-11 text-ink-2" disabled={busy} onClick={() => void remove()}>
            {t.clearSplit}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </details>
  );
}

async function responseError(result: Response, fallback: string): Promise<string> {
  const payload = (await result.json().catch(() => null)) as { error?: string } | null;
  return payload?.error || fallback;
}
