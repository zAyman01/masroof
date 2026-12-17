"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { apiFetch } from "@/lib/api";
import { Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LedgerTable, type EvidenceThumb } from "@/components/LedgerTable";
import type { SpendingChannelOption } from "@/components/SpendingChannelPicker";
import { loadTxnChatMap } from "@/lib/chat-history";
import type { LedgerRow } from "@/lib/dashboard";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import {
  apiErrorMessage,
  useAssignEntryChannelMutation,
  useDeleteEntryMutation,
  useRestoreEntryMutation,
  useSpendingChannelsQuery,
} from "@/store/api";

function subscribeHash(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** Records as a ledger page, newest first, each anchored as `#txn-<id>` (the linked one is highlighted). Delete soft-deletes and offers Undo (restore). */
export function Ledger({ rows, t, lang, title, total = false, userId }: { rows: LedgerRow[]; t: Dict; lang: Lang; title?: string; total?: boolean; userId?: number }) {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => "");
  const [pending, setPending] = useState<Set<number>>(new Set());
  const [evidenceByTxn, setEvidenceByTxn] = useState<Record<number, EvidenceThumb[]>>({});
  const [chatByTxn, setChatByTxn] = useState<Record<number, string>>({});
  // The channel list comes from the shared query cache, so a channel change invalidates it once
  // instead of every ledger fetching its own copy.
  const { data: channelSetup } = useSpendingChannelsQuery({ includeArchived: true });
  const spendingChannels: SpendingChannelOption[] = channelSetup?.spendingChannels ?? [];
  // Synchronous guard against a double tap before `pending` re-renders.
  const busyRef = useRef(new Set<number>());
  const [assignEntryChannel] = useAssignEntryChannelMutation();
  const [restoreEntry] = useRestoreEntryMutation();
  const [deleteEntry] = useDeleteEntryMutation();

  useEffect(() => {
    if (userId === undefined) return;
    queueMicrotask(() => setChatByTxn(loadTxnChatMap(userId)));
  }, [userId, rows]);

  useEffect(() => {
    const ids = rows.map((r) => r.id);
    if (ids.length === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch(`/api/evidence?transactionIds=${ids.join(",")}`);
        if (!res.ok || cancelled) return;
        const body = (await res.json()) as { evidence: Array<{ id: number; transactionId: number; url: string; mimeType: string }> };
        const map: Record<number, EvidenceThumb[]> = {};
        for (const e of body.evidence ?? []) {
          (map[e.transactionId] ??= []).push({ id: e.id, url: e.url, mimeType: e.mimeType });
        }
        if (!cancelled) setEvidenceByTxn(map);
      } catch {
        // Thumbnails are optional; the ledger still works without them.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rows]);

  const setBusy = (id: number, busy: boolean) => {
    if (busy) busyRef.current.add(id);
    else busyRef.current.delete(id);
    setPending((p) => {
      const next = new Set(p);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  async function changeSpendingChannel(id: number, spendingChannelId: number | null) {
    if (busyRef.current.has(id)) return;
    setBusy(id, true);
    try {
      // The mutation invalidates the Ledger and Channels tags, so the list refetches and the row
      // shows the new channel. A router.refresh() would not: in a static export it re-reads a
      // build-time payload that holds no user data.
      // The API takes null to unassign a channel; the hook's argument type does not say so yet.
      await assignEntryChannel({ id, spendingChannelId }).unwrap();
    } catch (e) {
      toast.error(apiErrorMessage(e, t.saveFailed));
    } finally {
      setBusy(id, false);
    }
  }

  async function restore(id: number) {
    try {
      await restoreEntry({ id }).unwrap();
      toast.success(t.restored);
    } catch {
      toast.error(t.restoreFailed);
    }
  }

  async function remove(id: number) {
    if (busyRef.current.has(id)) return;
    setBusy(id, true);
    try {
      await deleteEntry({ id }).unwrap();
      toast(`${t.deleted} ${localDigits(`#${id}`, lang)}`, {
        duration: 8000,
        action: { label: t.undo, onClick: () => void restore(id) },
      });
    } catch {
      toast.error(t.deleteFailed);
    } finally {
      setBusy(id, false);
    }
  }

  return (
    <section aria-labelledby="ledger-title" className="space-y-3">
      <h2 id="ledger-title" className="font-display text-2xl leading-snug font-bold">
        {title ?? t.ledger}
      </h2>
      {rows.length === 0 ? (
        <p className="border-y border-rule py-4 text-sm text-ink-2">{t.ledgerEmpty}</p>
      ) : (
        <LedgerTable
          rows={rows}
          t={t}
          lang={lang}
          caption={title ?? t.ledger}
          highlight={hash}
          total={total}
          spendingChannels={spendingChannels}
          onSpendingChannelChange={(id, channelId) => void changeSpendingChannel(id, channelId)}
          evidenceByTxn={evidenceByTxn}
          chatByTxn={chatByTxn}
          action={(r) => (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 text-ink-2 hover:text-destructive"
              disabled={pending.has(r.id)}
              onClick={() => void remove(r.id)}
            >
              <Trash2Icon aria-hidden />
              <span className="sr-only">
                {t.deleteLabel} {localDigits(`#${r.id}`, lang)}
              </span>
            </Button>
          )}
        />
      )}
    </section>
  );
}
