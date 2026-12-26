"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckIcon, Undo2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { AgentAction } from "@/lib/actions";
import { catName, type CategoryOption } from "@/lib/category-options";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { confirmReviewedAction, reviewedActionKey } from "@/lib/reviewed-action";
import { formatMoney } from "@masroof/domain/money";
import { useAppDispatch } from "@/store";
import { apiSlice, useRestoreEntryMutation } from "@/store/api";

type LedgerAction = Extract<AgentAction, { kind: "edit_entry" | "delete_entry" }>;

/** Reviews the server's Ledger proposal without exposing receipt evidence. */
export function LedgerActionCard({ action, t, lang, categories, proposalId, initialStatus, onStatusChange, registerConfirm }: {
  action: LedgerAction;
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  proposalId?: string;
  initialStatus?: "done" | "cancelled" | "undone";
  onStatusChange?: (status: "done" | "cancelled" | "undone") => void;
  registerConfirm?: (confirm: (() => void) | null) => void;
}) {
  const dispatch = useAppDispatch();
  const [restoreEntry] = useRestoreEntryMutation();
  const [status, setStatus] = useState<"open" | "saving" | "stale" | "done" | "cancelled" | "undone">(initialStatus ?? "open");
  const [error, setError] = useState(false);
  const busy = useRef(false);
  const requestId = useRef<string | null>(null);
  // Older saved conversations may contain proposals from before revision checks.
  const ready = Number.isInteger(action.expectedRevision) && action.expectedRevision > 0 &&
    (action.kind !== "edit_entry" || Boolean(action.previous));

  useEffect(() => {
    registerConfirm?.(null);
    return () => registerConfirm?.(null);
  }, [registerConfirm]);

  async function confirm() {
    if (busy.current || status !== "open" || !ready) return;
    busy.current = true;
    setError(false);
    setStatus("saving");
    try {
      requestId.current ??= reviewedActionKey(proposalId, "ledger");
      const result = await confirmReviewedAction(action, requestId.current);
      if (result === "stale") {
        setStatus("stale");
        return;
      }
      dispatch(apiSlice.util.invalidateTags(["Ledger", "Dashboard", "Channels", "Installments", "Debts"]));
      setStatus("done");
      onStatusChange?.("done");
    } catch {
      setStatus("open");
      setError(true);
    } finally {
      busy.current = false;
    }
  }

  async function undoDelete() {
    if (busy.current || action.kind !== "delete_entry") return;
    busy.current = true;
    try {
      await restoreEntry({ id: action.entryId }).unwrap();
      setStatus("undone");
      onStatusChange?.("undone");
    } catch {
      toast.error(t.restoreFailed);
    } finally {
      busy.current = false;
    }
  }

  if (status === "cancelled" || status === "undone") {
    return <p role="status" className="text-sm text-ink-2">{status === "cancelled" ? t.actionCancelled : t.actionRestored}</p>;
  }
  if (status === "done") {
    return <div role="status" className="flex flex-wrap items-center gap-3 text-sm">
      <span className="font-medium text-green">{action.kind === "delete_entry" ? t.actionDoneDeleted : t.actionDoneEdited}</span>
      {action.kind === "delete_entry" ? (
        <Button type="button" variant="ghost" onClick={() => void undoDelete()}><Undo2Icon aria-hidden />{t.undo}</Button>
      ) : (
        <Link href={`/ledger#txn-${action.entryId}`} className="font-bold text-blue underline underline-offset-4">{t.viewAllRecords}</Link>
      )}
    </div>;
  }

  function entryRows(entry: { amount: number; date: string; categoryKey: string | null; merchantNorm: string; type?: "expense" | "income" }): Array<[string, string]> {
    const category = categories.find((c) => c.key === entry.categoryKey);
    const categoryLabel = category ? catName(category, lang) : entry.categoryKey;
    return [
      [t.amount, formatMoney(entry.amount, lang)],
      [t.date, localDigits(entry.date, lang)],
      ...(entry.type ? [[t.type, entry.type === "expense" ? t.typeExpense : t.typeIncome] as [string, string]] : []),
      ...(categoryLabel ? [[t.category, categoryLabel] as [string, string]] : []),
      ...(entry.merchantNorm ? [[t.actionMerchantLabel, entry.merchantNorm] as [string, string]] : []),
    ];
  }
  function details(rows: Array<[string, string]>) {
    return <dl className="space-y-2 rounded-md border border-dashed border-rule bg-paper-2/60 p-3 text-sm">
      {rows.map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-2">
        <dt className="text-ink-2">{label}</dt><dd dir="auto" className="font-semibold text-ink">{value}</dd>
      </div>)}
    </dl>;
  }
  return <div className="torn paper-stock max-w-xl px-4 pt-4 pb-7 shadow-[var(--shadow-2)] sm:px-5">
    <section className="space-y-4" aria-label={action.kind === "delete_entry" ? t.actionDeleteEntryTitle : t.actionEditEntryTitle}>
      <h2 className="kicker">{action.kind === "delete_entry" ? t.actionDeleteEntryTitle : t.actionEditEntryTitle}</h2>
      <p className="text-sm text-ink-2">{localDigits(`#${action.entryId}`, lang)}</p>
      {action.kind === "edit_entry" && action.previous && <div className="space-y-2">
        <h3 className="text-sm font-semibold">{t.tryBefore}</h3>
        {details(entryRows(action.previous))}
        <h3 className="text-sm font-semibold">{t.tryAfter}</h3>
      </div>}
      {details(entryRows(action))}
      {action.kind === "edit_entry" && action.previous && action.previous.note !== action.note && (
        <p className="text-sm text-ink-2">{t.actionNoteChanged}</p>
      )}
      {action.kind === "delete_entry" && <p className="text-xs text-ink-2">{t.actionDeleteConfirmNote}</p>}
      {(status === "stale" || !ready) && <p role="alert" className="text-sm text-destructive">{t.debtProposalChanged}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{t.debtProposalUncertain}</p>}
      <div className="flex flex-col-reverse gap-3 sm:flex-row">
        <Button type="button" variant="outline" disabled={status === "saving" || error} onClick={() => {
          setStatus("cancelled");
          onStatusChange?.("cancelled");
        }}>{t.cancel}</Button>
        <Button type="button" disabled={status !== "open" || !ready} aria-busy={status === "saving"} onClick={() => void confirm()}>
          <CheckIcon aria-hidden />{status === "saving" ? t.actionApplying : t.actionConfirmApply}
        </Button>
      </div>
    </section>
  </div>;
}
