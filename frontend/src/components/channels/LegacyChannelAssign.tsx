"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { ChannelOverview, ChannelOverviewRow } from "@/lib/channels";
import { formatMoney } from "@masroof/domain/money";
import { shortDate, type Dict, type Lang } from "@/lib/i18n";
import { apiErrorMessage, useAssignEntryChannelMutation } from "@/store/api";

/**
 * Legacy records in this cycle that predate channels. Assigning one replays its Pay Cycle, so an
 * assignment that would overdraw a channel is rejected instead of silently saved.
 */
export function LegacyChannelAssign({
  t,
  lang,
  channels,
  records,
}: {
  t: Dict;
  lang: Lang;
  channels: ChannelOverviewRow[];
  records: ChannelOverview["unassignedRecords"];
}) {
  const ids = useId();
  const active = channels.filter((channel) => !channel.archived);
  const [sourceId, setSourceId] = useState(String(active[0]?.channelId ?? ""));
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [assignEntryChannel] = useAssignEntryChannelMutation();

  if (records.length === 0 || active.length === 0) return null;

  async function assign(id: number) {
    if (!sourceId) return;
    setBusyId(id);
    setError(null);
    try {
      // The mutation invalidates the Ledger and Channels tags, so the record leaves the unassigned
      // list. A router.refresh() would not: in a static export it re-reads a build-time payload
      // that holds no user data.
      await assignEntryChannel({ id, spendingChannelId: Number(sourceId) }).unwrap();
    } catch (e) {
      setError(apiErrorMessage(e, t.saveFailed));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="space-y-3 rounded-lg border border-dashed border-rule p-4" aria-labelledby={`${ids}-title`}>
      <div className="space-y-1">
        <h2 id={`${ids}-title`} className="font-display text-xl font-bold">
          {t.legacyRecords}
        </h2>
        <p className="text-sm text-ink-2">{t.legacyRecordsHint}</p>
      </div>
      <div className="max-w-sm space-y-2">
        <label htmlFor={`${ids}-channel`} className="text-sm font-medium">
          {t.spendingChannel}
        </label>
        <NativeSelect id={`${ids}-channel`} value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
          {active.map((channel) => (
            <option key={channel.channelId} value={channel.channelId}>
              {channel.kindName}
            </option>
          ))}
        </NativeSelect>
      </div>
      <ul className="space-y-2">
        {records.map((record) => (
          <li key={record.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-rule pt-2">
            <span className="text-sm">
              <span className="num">{formatMoney(record.amount, lang)}</span>
              <span className="ms-2 text-ink-2">
                {record.type === "income" ? t.channelIncome : t.channelSpending} · {shortDate(record.date, lang)}
                {record.merchantNorm || record.note ? ` · ${record.merchantNorm || record.note}` : ""}
              </span>
            </span>
            <Button type="button" variant="outline" className="h-11" disabled={busyId === record.id} onClick={() => void assign(record.id)}>
              {t.assignChannel}
            </Button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
