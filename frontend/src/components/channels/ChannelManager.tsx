"use client";

import { useState } from "react";
import { ArchiveIcon, ArchiveRestoreIcon, CheckIcon, PencilIcon, PlusIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { IncomeSplitPanel } from "@/components/channels/IncomeSplitPanel";
import type { ChannelOverview } from "@/lib/channels";
import type { Dict, Lang } from "@/lib/i18n";
import { foldText } from "@masroof/domain/text";
import {
  apiErrorMessage,
  useCreateSpendingChannelsMutation,
  useRenameSpendingChannelMutation,
  useReplaceSpendingChannelsMutation,
} from "@/store/api";

type SplitPayload = {
  mode: "percentage" | "flat_amount";
  destinations: Array<{ kindName: string; shareBasisPoints?: number; flatAmount?: number }>;
} | null;

/**
 * The channels themselves: add, rename, archive or restore, pick where the
 * salary lands, and edit the split. Channel writes go through the channel
 * services, so the ledger replay rules stay in one place.
 */
export function ChannelManager({ t, lang, overview }: { t: Dict; lang: Lang; overview: ChannelOverview }) {
  const channelById = new Map(overview.channels.map((channel) => [channel.channelId, channel]));
  const active = overview.channels.filter((channel) => !channel.archived);
  const archived = overview.channels.filter((channel) => channel.archived);
  const sourceId = overview.incomeReceivingChannelId;
  const source = sourceId === null ? null : channelById.get(sourceId);

  const [newKind, setNewKind] = useState("");
  const [sourceChoice, setSourceChoice] = useState("");
  const [renameId, setRenameId] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmArchiveId, setConfirmArchiveId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveSetup] = useCreateSpendingChannelsMutation();
  const [replaceChannels] = useReplaceSpendingChannelsMutation();
  const [renameChannel] = useRenameSpendingChannelMutation();

  const effectiveSourceChoice =
    active.some((channel) => String(channel.channelId) === sourceChoice)
      ? sourceChoice
      : String(sourceId ?? active[0]?.channelId ?? "");

  /** The saved split expressed in kind names, minus a source it may no longer point at. */
  function currentSplitFor(sourceKindName: string): SplitPayload {
    const split = overview.incomeSplit;
    if (!split) return null;
    const destinations = split.destinations.flatMap((destination) => {
      const channel = channelById.get(destination.channelId);
      if (!channel || channel.archived || channel.kindName === sourceKindName) return [];
      return [
        split.mode === "percentage"
          ? { kindName: channel.kindName, shareBasisPoints: destination.shareBasisPoints }
          : { kindName: channel.kindName, flatAmount: destination.flatAmount },
      ];
    });
    return destinations.length > 0 ? { mode: split.mode, destinations } : null;
  }

  async function runChannelAction(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(apiErrorMessage(e, t.saveFailed));
    } finally {
      setBusy(false);
    }
  }

  function addChannel() {
    const kindName = newKind.trim();
    if (!kindName) return;
    if (overview.channels.some((channel) => foldText(channel.kindName) === foldText(kindName))) {
      setError(t.channelNameTaken);
      return;
    }
    void runChannelAction(async () => {
      const sourceKindName = source?.kindName ?? kindName;
      await saveSetup({
        kindNames: [...active.map((channel) => channel.kindName), kindName],
        incomeReceivingChannelKindName: sourceKindName,
        incomeSplit: currentSplitFor(sourceKindName),
      }).unwrap();
      setNewKind("");
    });
  }

  function saveSource() {
    const chosen = active.find((channel) => String(channel.channelId) === effectiveSourceChoice);
    if (!chosen || chosen.channelId === sourceId) return;
    void runChannelAction(async () => {
      await saveSetup({
        kindNames: active.map((channel) => channel.kindName),
        incomeReceivingChannelKindName: chosen.kindName,
        incomeSplit: currentSplitFor(chosen.kindName),
      }).unwrap();
    });
  }

  function archiveChannel(channelId: number) {
    const channel = channelById.get(channelId);
    if (!channel) return;
    if (channelId === sourceId) {
      setError(t.cannotArchiveSource);
      return;
    }
    void runChannelAction(async () => {
      await replaceChannels({ kindNames: active.filter((c) => c.channelId !== channelId).map((c) => c.kindName) }).unwrap();
      setConfirmArchiveId(null);
    });
  }

  function restoreChannel(kindName: string) {
    void runChannelAction(async () => {
      const sourceKindName = source?.kindName ?? kindName;
      await saveSetup({
        kindNames: [...active.map((channel) => channel.kindName), kindName],
        incomeReceivingChannelKindName: sourceKindName,
        incomeSplit: currentSplitFor(sourceKindName),
      }).unwrap();
    });
  }

  function saveRename() {
    if (renameId === null) return;
    const kindName = renameValue.trim();
    if (!kindName) return;
    if (overview.channels.some((channel) => channel.channelId !== renameId && foldText(channel.kindName) === foldText(kindName))) {
      setError(t.channelNameTaken);
      return;
    }
    void runChannelAction(async () => {
      await renameChannel({ id: renameId, kindName }).unwrap();
      setRenameId(null);
    });
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3" aria-labelledby="channel-manage-title">
        <div className="space-y-1">
          <h2 id="channel-manage-title" className="font-display text-2xl font-bold">
            {t.manageChannels}
          </h2>
          <p className="text-sm text-ink-2">{t.manageChannelsHint}</p>
        </div>

        <ul className="space-y-2">
          {overview.channels.map((channel) => {
            const isSource = channel.channelId === sourceId;
            const renaming = renameId === channel.channelId;
            return (
              <li key={channel.channelId} className="rounded-lg border border-rule p-3">
                {renaming ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <Label htmlFor={`rename-${channel.channelId}`}>{t.channelName}</Label>
                      <Input
                        id={`rename-${channel.channelId}`}
                        className="h-11"
                        maxLength={60}
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            saveRename();
                          }
                        }}
                      />
                    </div>
                    <Button type="button" className="h-11" disabled={busy || !renameValue.trim()} onClick={saveRename}>
                      <CheckIcon className="size-4" aria-hidden />
                      {t.save}
                    </Button>
                    <Button type="button" variant="ghost" className="h-11" disabled={busy} onClick={() => setRenameId(null)}>
                      <XIcon className="size-4" aria-hidden />
                      {t.cancel}
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="me-auto min-w-0 break-words font-semibold">
                      {channel.kindName}
                      {isSource && <span className="ms-2 text-xs font-normal text-green">{t.incomeSourceBadge}</span>}
                      {channel.archived && <span className="ms-2 text-xs font-normal text-ink-2">{t.archived}</span>}
                    </span>
                    {!channel.archived && (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-11"
                          disabled={busy}
                          onClick={() => {
                            setRenameId(channel.channelId);
                            setRenameValue(channel.kindName);
                          }}
                        >
                          <PencilIcon className="size-4" aria-hidden />
                          {t.rename}
                        </Button>
                        {confirmArchiveId === channel.channelId ? (
                          <Button type="button" variant="destructive" className="h-11" disabled={busy} onClick={() => archiveChannel(channel.channelId)}>
                            <ArchiveIcon className="size-4" aria-hidden />
                            {t.confirmArchive}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            className="h-11 text-ink-2"
                            disabled={busy}
                            onClick={() => setConfirmArchiveId(channel.channelId)}
                          >
                            <ArchiveIcon className="size-4" aria-hidden />
                            {t.archiveChannel}
                          </Button>
                        )}
                      </>
                    )}
                    {channel.archived && (
                      <Button type="button" variant="ghost" className="h-11" disabled={busy} onClick={() => restoreChannel(channel.kindName)}>
                        <ArchiveRestoreIcon className="size-4" aria-hidden />
                        {t.restoreChannel}
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {archived.length > 0 && <p className="text-xs text-ink-2">{t.archivedChannelNote}</p>}

        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <Label htmlFor="new-channel-kind">{t.channelName}</Label>
            <Input
              id="new-channel-kind"
              className="h-11"
              maxLength={60}
              placeholder={t.customKindPlaceholder}
              value={newKind}
              onChange={(e) => setNewKind(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addChannel();
                }
              }}
            />
          </div>
          <Button type="button" className="h-11" disabled={busy || !newKind.trim()} onClick={addChannel}>
            <PlusIcon className="size-4" aria-hidden />
            {t.addChannel}
          </Button>
        </div>
      </section>

      {active.length > 0 && (
        <section className="space-y-3" aria-labelledby="channel-source-title">
          <div className="space-y-1">
            <h2 id="channel-source-title" className="font-display text-2xl font-bold">
              {t.incomeReceivingChannel}
            </h2>
            <p className="text-sm text-ink-2">{t.incomeReceivingChannelHint}</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1 space-y-1 sm:max-w-xs">
              <Label htmlFor="channel-source">{t.incomeReceivingChannel}</Label>
              <NativeSelect id="channel-source" className="h-11" value={effectiveSourceChoice} onChange={(e) => setSourceChoice(e.target.value)}>
                {active.map((channel) => (
                  <option key={channel.channelId} value={channel.channelId}>
                    {channel.kindName}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button type="button" variant="outline" className="h-11" disabled={busy || Number(effectiveSourceChoice) === sourceId} onClick={saveSource}>
              {t.save}
            </Button>
          </div>
        </section>
      )}

      {sourceId !== null && <IncomeSplitPanel key={JSON.stringify(overview.incomeSplit)} t={t} lang={lang} overview={overview} />}

      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
