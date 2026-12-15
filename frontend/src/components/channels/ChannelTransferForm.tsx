"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { ChannelOverviewRow } from "@/lib/channels";
import { apiFetch } from "@/lib/api";
import { egpTextToPiasters } from "@/lib/drafts";
import type { Dict } from "@/lib/i18n";

/** Manual Channel Transfer: a real move of money between two channels in this Pay Cycle. */
export function ChannelTransferForm({
  t,
  channels,
  today,
  defaultFromId,
}: {
  t: Dict;
  channels: ChannelOverviewRow[];
  today: string;
  defaultFromId: number | null;
}) {
  const router = useRouter();
  const ids = useId();
  const active = channels.filter((channel) => !channel.archived);
  const [fromChannelId, setFromChannelId] = useState(String(defaultFromId ?? active[0]?.channelId ?? ""));
  const [toChannelId, setToChannelId] = useState(String(active.find((channel) => channel.channelId !== defaultFromId)?.channelId ?? ""));
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today);
  const [batchId, setBatchId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const piasters = egpTextToPiasters(amount);
    if (piasters === null || !fromChannelId || !toChannelId || fromChannelId === toChannelId || !date) {
      setError(t.invalidTransfer);
      return;
    }
    setBusy(true);
    setError(null);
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
          batchId,
        }),
      });
      if (!result.ok) {
        const payload = (await result.json().catch(() => null)) as { error?: string } | null;
        setError(payload?.error || t.saveFailed);
        return;
      }
      setAmount("");
      setNote("");
      setBatchId(crypto.randomUUID());
      router.refresh();
    } catch {
      setError(t.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  if (active.length < 2) return null;

  return (
    <details className="rounded-lg border border-dashed border-rule p-4">
      <summary className="cursor-pointer font-display text-xl font-bold">{t.addChannelTransfer}</summary>
      <p className="mt-1 text-sm text-ink-2">{t.transferHint}</p>
      <form onSubmit={submit} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-2">
          <Label htmlFor={`${ids}-from`}>{t.transferFrom}</Label>
          <NativeSelect id={`${ids}-from`} value={fromChannelId} onChange={(e) => setFromChannelId(e.target.value)}>
            {active.map((channel) => (
              <option key={channel.channelId} value={channel.channelId}>
                {channel.kindName}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${ids}-to`}>{t.transferTo}</Label>
          <NativeSelect id={`${ids}-to`} value={toChannelId} onChange={(e) => setToChannelId(e.target.value)}>
            {active.map((channel) => (
              <option key={channel.channelId} value={channel.channelId}>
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
        <Button type="submit" className="h-11 self-end" disabled={busy} aria-busy={busy}>
          {t.addChannelTransfer}
        </Button>
      </form>
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </details>
  );
}
