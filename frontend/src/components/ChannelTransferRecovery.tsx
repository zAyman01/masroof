"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { SpendingChannelOption } from "@/components/SpendingChannelPicker";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import type { Dict } from "@/lib/i18n";
import { apiErrorMessage, useCreateChannelTransferMutation } from "@/store/api";

export type ChannelConflict = { channelId: number; shortfall: number };

export function ChannelTransferRecovery({
  t,
  conflicts,
  channels,
  date,
  onConfirmed,
}: {
  t: Dict;
  conflicts: ChannelConflict[];
  channels: SpendingChannelOption[];
  date: string;
  onConfirmed: () => void;
}) {
  const firstConflict = conflicts[0];
  const destination = firstConflict?.channelId ?? channels[0]?.id ?? 0;
  const otherChannels = channels.filter((channel) => channel.id !== destination && !channel.archived);
  const [transferBatchId, setTransferBatchId] = useState(() => crypto.randomUUID());
  const [fromChannelId, setFromChannelId] = useState(String(otherChannels[0]?.id ?? ""));
  const [amount, setAmount] = useState(piastersToEgpText(firstConflict?.shortfall ?? 0));
  const [error, setError] = useState<string | null>(null);
  const [createChannelTransfer] = useCreateChannelTransferMutation();

  if (!firstConflict || otherChannels.length === 0) return null;

  async function confirmTransfer() {
    if (!firstConflict) return;
    const shortfall = piastersToEgpText(firstConflict.shortfall);
    const requested = amount.trim() || shortfall;
    const piasters = egpTextToPiasters(requested);
    if (piasters === null || !fromChannelId) {
      setError(t.invalidTransfer);
      return;
    }
    try {
      // The mutation invalidates the Channels, Dashboard and Ledger tags, so the balances refresh.
      await createChannelTransfer({
        date,
        amount: piasters,
        fromChannelId: Number(fromChannelId),
        toChannelId: destination,
        note: "",
        batchId: transferBatchId,
      }).unwrap();
    } catch (e) {
      setError(apiErrorMessage(e, t.saveFailed));
      return;
    }
    setTransferBatchId(crypto.randomUUID());
    setError(null);
    onConfirmed();
  }

  return (
    <section className="space-y-3 rounded-lg border border-flag bg-note/30 p-3" aria-label={t.recoverShortfall}>
      <p className="text-sm font-semibold">{t.recoverShortfall}</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="recovery-source">{t.transferFrom}</Label>
          <NativeSelect id="recovery-source" value={fromChannelId} onChange={(e) => setFromChannelId(e.target.value)}>
            {otherChannels.map((channel) => <option key={channel.id} value={channel.id}>{channel.kindName}</option>)}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="recovery-amount">{t.amount}</Label>
          <Input id="recovery-amount" className="num h-11" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <Button type="button" className="h-11 self-end" onClick={() => void confirmTransfer()}>{t.addChannelTransfer}</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  );
}
