"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { apiFetch } from "@/lib/api";
import { PencilLine, Trash2Icon, X } from "lucide-react";
import { toast } from "sonner";
import { CategoryPicker } from "@/components/CategoryPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LedgerTable, type EvidenceThumb } from "@/components/LedgerTable";
import type { SpendingChannelOption } from "@/components/SpendingChannelPicker";
import { loadTxnChatMap } from "@/lib/chat-history";
import type { CategoryOption } from "@/lib/category-options";
import type { LedgerRow } from "@/lib/dashboard";
import { piastersToEgpText } from "@/lib/drafts";
import { localDigits, type Dict, type DictKey, type Lang } from "@/lib/i18n";
import { installmentEditErrorKey, installmentEditProblem, type InstallmentEditValues } from "@/lib/ledger-edit";
import {
  apiErrorMessage,
  useAssignEntryChannelMutation,
  useCategoriesQuery,
  useDeleteEntryMutation,
  useRestoreEntryMutation,
  useSpendingChannelsQuery,
  useUpdateEntryMutation,
} from "@/store/api";

const NO_CATEGORIES: CategoryOption[] = [];

function subscribeHash(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/**
 * The sheet that corrects a linked payment: an installment payment or a debt repayment. Its
 * amount, its date and its category.
 *
 * The correction keeps the link, so the amount cannot pass what the installment still collects or
 * what the debt still owes, and the date decides the Pay Cycle the payment counts in. The channel
 * stays where the row's own picker put it.
 */
function LinkedPaymentSheet({
  row,
  t,
  lang,
  categories,
  saving,
  error,
  onClose,
  onSave,
}: {
  row: LedgerRow;
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  saving: boolean;
  error: DictKey | null;
  onClose: () => void;
  onSave: (values: InstallmentEditValues) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [amount, setAmount] = useState(() => piastersToEgpText(row.amount));
  const [date, setDate] = useState(row.date);
  const [categoryKey, setCategoryKey] = useState(row.categoryKey);
  // A payoff paid a whole plan off: its amount is locked to the remainders it covers.
  const payoff = (row.installment?.allocations?.length ?? 0) > 1;
  // A debt repayment is corrected for its own debt: the sheet names the debt, not a row.
  const debt = row.debt ?? null;

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="installment-edit-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close();
      }}
      className="paper-stock m-0 mt-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-md p-0 shadow-(--shadow-2) backdrop:bg-ink/30"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave({ amount, date, categoryKey });
        }}
        className="space-y-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="installment-edit-title" className="font-hand text-2xl">
              {debt ? t.debtPayTitle : t.ledgerEditTitle}
            </h2>
            <p className="text-sm text-ink-2 wrap-anywhere">
              {debt ? (
                debt.debtName
              ) : (
                <>
                  {row.installment?.planName} ·{" "}
                  {payoff ? t.daftarPayoff : `${t.ledgerEditRow} ${row.installment?.sequence}`}
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label={t.cancel}
            className="inline-grid size-10 shrink-0 place-items-center rounded-md text-ink-2 hover:bg-paper-2 hover:text-ink"
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="installment-edit-amount">{t.ledgerEditAmount}</Label>
            <Input
              id="installment-edit-amount"
              className="num h-11"
              inputMode="decimal"
              value={amount}
              readOnly={payoff}
              placeholder={t.placeholderAmount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="installment-edit-date">{t.ledgerEditDate}</Label>
            <Input
              id="installment-edit-date"
              type="date"
              className="num h-11"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="installment-edit-category">{t.ledgerEditCategory}</Label>
            <CategoryPicker
              id="installment-edit-category"
              t={t}
              lang={lang}
              categories={categories}
              value={categoryKey}
              onChange={setCategoryKey}
              kind="expense"
              nature="variable"
            />
          </div>
        </div>

        {payoff && <p className="text-xs text-ink-2">{t.ledgerEditPayoff}</p>}

        {error && (
          <p role="alert" className="text-sm font-medium text-margin">
            {t[error]}
          </p>
        )}

        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" className="h-11" onClick={() => dialog.current?.close()}>
            {t.cancel}
          </Button>
          <Button type="submit" className="h-11" disabled={saving} aria-busy={saving}>
            <PencilLine aria-hidden />
            {saving ? t.ledgerEditSaving : t.save}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

/**
 * Records as a ledger page, newest first, each anchored as `#txn-<id>` (the linked one is
 * highlighted). Delete soft-deletes and offers Undo (restore). The expenses that pay an installment
 * also get a correction sheet: their amount, their date and their category.
 */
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
  // The linked payments get a correction sheet: an ordinary expense keeps the row's
  // channel, delete and undo only.
  const [editing, setEditing] = useState<LedgerRow | null>(null);
  const [editError, setEditError] = useState<DictKey | null>(null);
  const [updateEntry, { isLoading: saving }] = useUpdateEntryMutation();
  const { data: categoryData } = useCategoriesQuery();
  const categories = categoryData?.categories ?? NO_CATEGORIES;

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

  /** Corrects a linked payment: the amount, the date and the category it carries. */
  async function saveInstallment(values: InstallmentEditValues) {
    if (!editing) return;
    const problem = installmentEditProblem(values);
    if (problem) {
      setEditError(problem);
      return;
    }
    setEditError(null);
    try {
      await updateEntry({
        id: editing.id,
        amount: values.amount,
        date: values.date,
        categoryKey: values.categoryKey,
      }).unwrap();
      toast.success(t.ledgerEditSaved);
      setEditing(null);
    } catch (cause) {
      setEditError(installmentEditErrorKey(cause));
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
            <div className="flex items-center">
              {(r.installment || r.debt) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 text-ink-2 hover:text-ink"
                  aria-label={`${t.ledgerEditTitle} ${localDigits(`#${r.id}`, lang)}`}
                  onClick={() => {
                    setEditError(null);
                    setEditing(r);
                  }}
                >
                  <PencilLine className="size-4" aria-hidden />
                </Button>
              )}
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
            </div>
          )}
        />
      )}

      {editing && (
        <LinkedPaymentSheet
          row={editing}
          t={t}
          lang={lang}
          categories={categories}
          saving={saving}
          error={editError}
          onClose={() => setEditing(null)}
          onSave={(values) => void saveInstallment(values)}
        />
      )}
    </section>
  );
}
