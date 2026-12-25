"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { formatMoney } from "@masroof/domain/money";
import { AlertTriangleIcon, CheckIcon, XIcon } from "lucide-react";
import { ChannelTransferRecovery, type ChannelConflict } from "@/components/ChannelTransferRecovery";
import { CategoryPicker } from "@/components/CategoryPicker";
import { NumInput } from "@/components/NumInput";
import { toast } from "sonner";
import type { Draft } from "@/lib/drafts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { SpendingChannelPicker, type SpendingChannelOption } from "@/components/SpendingChannelPicker";
import { type CategoryOption } from "@/lib/category-options";
import {
  buildEntriesPayload,
  egpTextToPiasters,
  flagField,
  flagReasonKey,
  liveFlags,
  piastersToEgpText,
  type EntrySource,
} from "@/lib/drafts";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useCreateEntriesMutation } from "@/store/api";

type Row = { draft: Draft; amountText: string };

const AMBER = "border-flag ring-2 ring-flag/25";

/**
 * Editable drafts. Nothing is saved until Confirm. Mount a fresh card (new `key`) for every
 * new set of drafts: its batch id is minted once per mount and reused on retry, so a double tap
 * or a retry after a network error saves the batch once.
 */
export function ConfirmCard({
  t,
  lang,
  drafts,
  source,
  categories,
  spendingChannels = [],
  defaultChannelId = null,
  today,
  evidenceIds = [],
  onCancel,
  onSaved,
  registerConfirm,
  compact = false,
}: {
  t: Dict;
  lang: Lang;
  drafts: Draft[];
  source: EntrySource;
  categories: CategoryOption[];
  spendingChannels?: SpendingChannelOption[];
  /** The channel the user used last; drafts that name none start there instead of unassigned. */
  defaultChannelId?: number | null;
  today: string;
  evidenceIds?: number[];
  onCancel: () => void;
  /** Called with the saved ids after a successful save instead of going to the dashboard (Ask stays in place). */
  onSaved?: (ids: number[]) => void;
  /** Registers the confirm action so a short "yes"/"ok" can confirm this card. */
  registerConfirm?: (confirm: (() => void) | null) => void;
  /** Inside a chat thread: no heading or intro, the thread already says what this is. */
  compact?: boolean;
}) {
  const router = useRouter();
  const ids = useId();
  const [batchId] = useState(() => crypto.randomUUID());
  const [rows, setRows] = useState<Row[]>(() =>
    drafts.map((d) => ({ draft: { ...d, spendingChannelId: d.spendingChannelId ?? defaultChannelId ?? null }, amountText: piastersToEgpText(d.amount) })),
  );
  const [submitting, setSubmitting] = useState(false);
  // Synchronous guard: two taps in the same frame both see submitting === false.
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicateSalary, setDuplicateSalary] = useState<{ amount: number; date: string } | null>(null);
  const [recovery, setRecovery] = useState<{ conflicts: ChannelConflict[]; date: string } | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [createEntries] = useCreateEntriesMutation();

  function patch(draftId: string, p: Partial<Draft>, amountText?: string) {
    setDuplicateSalary(null);
    setRows((rs) =>
      rs.map((r) =>
        r.draft.draftId === draftId
          ? { draft: { ...r.draft, ...p }, amountText: amountText ?? r.amountText }
          : r,
      ),
    );
  }

  function changeType(row: Row, type: Draft["type"]) {
    const ok = categories.some((c) => c.key === row.draft.categoryKey && c.kind === type);
    const fallback =
      categories.find((c) => c.kind === type && (type === "income" ? c.key === "salary" : c.key === "other")) ??
      categories.find((c) => c.kind === type);
    patch(row.draft.draftId, { type, categoryKey: ok ? row.draft.categoryKey : (fallback?.key ?? row.draft.categoryKey) });
  }

  async function confirm() {
    if (inFlight.current) return;
    const amounts = rows.map((r) => egpTextToPiasters(r.amountText));
    if (amounts.some((a) => a === null) || rows.some((r) => !r.draft.date)) {
      setShowErrors(true);
      return;
    }
    const edited = rows.map((r, i) => ({ ...r.draft, amount: amounts[i] as number }));
    inFlight.current = true;
    setSubmitting(true);
    setDuplicateSalary(null);
    setError(null);
    setRecovery(null);
    try {
      // The mutation invalidates the Ledger, Dashboard and Channels tags, so the saved entries
      // show up. A router.refresh() would not: in a static export it re-reads a build-time payload
      // that holds no user data.
      const result = (await createEntries(buildEntriesPayload(batchId, source, drafts, edited, evidenceIds)).unwrap()) as {
        ids: number[];
      };
      if (onSaved) {
        onSaved(result.ids);
        return;
      }
      toast.success(edited.length > 1 ? t.savedMany : t.saved, {
        action: { label: t.addMore, onClick: () => router.push("/ask") },
      });
      router.push("/dashboard");
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 409) {
        const payload = (e as { data?: { error?: string; code?: string; conflicts?: ChannelConflict[]; amount?: number; date?: string } }).data;
        if (payload?.code === "salary_already_recorded" && typeof payload.amount === "number" && typeof payload.date === "string") {
          setDuplicateSalary({ amount: payload.amount, date: payload.date });
          inFlight.current = false;
          setSubmitting(false);
          return;
        }
        if (payload?.code) {
          const conflicts = payload.conflicts ?? [];
          const conflictChannelId = conflicts[0]?.channelId;
          const conflictSource = edited.find((entry) => entry.type === "expense" && entry.spendingChannelId === conflictChannelId);
          setRecovery(conflicts.length > 0 ? { conflicts, date: conflictSource?.date ?? edited[0]?.date ?? today } : null);
          setError(payload.error || t.saveFailed);
          inFlight.current = false;
          setSubmitting(false);
          return;
        }
        router.push("/setup");
        return;
      }
      // Same batch id on retry: the server will not save it twice.
      setError(t.saveFailed);
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  useEffect(() => {
    registerConfirm?.(() => {
      void confirm();
    });
    return () => registerConfirm?.(null);
    // confirm closes over current state; registration is refreshed by renders.
  });

  return (
    <section aria-labelledby={`${ids}-title`} className="space-y-5">
      <div className={cn("space-y-1", compact && "sr-only")}>
        <h2 id={`${ids}-title`} className="font-display text-2xl font-bold">
          {t.confirmTitle}
        </h2>
        <p className="text-sm text-ink-2">{t.confirmIntro}</p>
      </div>

      {rows.length === 0 && <p className="border-y border-dashed border-rule py-4 text-sm text-ink-2">{t.allRemoved}</p>}

      <ol className="divide-y divide-dashed divide-rule border-y border-dashed border-rule">
        {rows.map((row, i) => {
          const d = row.draft;
          const amountOk = egpTextToPiasters(row.amountText) !== null;
          // Field flags follow the current values (re-checked on every edit, same rules as the
          // server); entry-level flags from the parser stay for the life of the card.
          const flags = liveFlags(d, amountOk, today);
          const entryFlagged = flags.some((f) => flagField(f) === "entry");
          const amountFlagged = flags.includes("amount_invalid") || (showErrors && !amountOk);
          const dateFlagged = flags.includes("date_out_of_range");
          const fid = (k: string) => `${ids}-${d.draftId}-${k}`;
          const reasonsId = fid("reasons");
          return (
            <li
              key={d.draftId}
              className={cn(
                "relative space-y-4 py-4",
                entryFlagged && "-mx-3 border-s-[3px] border-s-amber bg-note/40 px-3",
              )}
              aria-describedby={flags.length ? reasonsId : undefined}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="kicker">
                  {t.entryN} {localDigits(i + 1, lang)}
                </h3>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 text-ink-2"
                  disabled={submitting}
                  onClick={() => setRows((rs) => rs.filter((r) => r.draft.draftId !== d.draftId))}
                >
                  <XIcon aria-hidden />
                  <span className="sr-only">
                    {t.removeDraft} ({localDigits(i + 1, lang)})
                  </span>
                </Button>
              </div>

              {flags.length > 0 && (
                <ul id={reasonsId} className="space-y-1">
                  {flags.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm font-medium text-flag">
                      <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                      {t[flagReasonKey(f)]}
                    </li>
                  ))}
                </ul>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor={fid("amount")}>{t.amount}</Label>
                  <NumInput
                    id={fid("amount")}
                    lang={lang}
                    className={cn("num h-11 text-lg font-semibold", amountFlagged && AMBER)}
                    inputMode="decimal"
                    placeholder={t.placeholderAmount}
                    value={row.amountText}
                    disabled={submitting}
                    aria-invalid={showErrors && !amountOk}
                    onChange={(amountText) => patch(d.draftId, {}, amountText)}
                  />
                  {showErrors && !amountOk && (
                    <p role="alert" className="text-xs font-medium text-destructive">
                      {t.errAmount}
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor={fid("type")}>{t.type}</Label>
                  <NativeSelect
                    id={fid("type")}
                    value={d.type}
                    disabled={submitting}
                    onChange={(e) => changeType(row, e.target.value as Draft["type"])}
                  >
                    <option value="expense">{t.typeExpense}</option>
                    <option value="income">{t.typeIncome}</option>
                  </NativeSelect>
                </div>
                <div className="space-y-2">
                  <Label htmlFor={fid("cat")}>{t.category}</Label>
                  <CategoryPicker
                    id={fid("cat")}
                    t={t}
                    lang={lang}
                    categories={categories}
                    value={d.categoryKey}
                    onChange={(categoryKey) => patch(d.draftId, { categoryKey })}
                    kind={d.type}
                    nature="variable"
                    disabled={submitting}
                  />
                </div>
                {spendingChannels.length > 0 && (
                  <SpendingChannelPicker
                    id={fid("spending-channel")}
                    label={t.spendingChannel}
                    unassignedLabel={t.unassigned}
                    value={d.spendingChannelId ?? null}
                    channels={spendingChannels}
                    disabled={submitting}
                    onChange={(spendingChannelId) => patch(d.draftId, { spendingChannelId })}
                  />
                )}
                <div className="space-y-2">
                  <Label htmlFor={fid("date")}>{t.date}</Label>
                  <Input
                    id={fid("date")}
                    type="date"
                    className={cn("num h-11", dateFlagged && AMBER)}
                    value={d.date}
                    max={today}
                    disabled={submitting}
                    onChange={(e) => patch(d.draftId, { date: e.target.value })}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor={fid("note")}>{t.note}</Label>
                  <Input
                    id={fid("note")}
                    className="h-11"
                    placeholder={t.placeholderNote}
                    value={d.note}
                    maxLength={200}
                    disabled={submitting}
                    onChange={(e) => patch(d.draftId, { note: e.target.value })}
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {evidenceIds.length > 0 && (
        <p className="text-xs text-ink-2">{t.receiptPhotos}: {localDigits(evidenceIds.length, lang)}</p>
      )}

      {duplicateSalary && (
        <div role="alert" className="space-y-2 text-sm">
          <p>{lang === "ar" ? "دخل هذه الدورة مسجّل بالفعل" : "This cycle already includes regular income"} · {formatMoney(duplicateSalary.amount, lang)}</p>
          <Link href="/channels?view=manage" className="underline">{lang === "ar" ? "تصحيح الدخل" : "Correct income"}</Link>
          <Button type="button" variant="outline" className="mx-2" onClick={() => {
            const match = rows.find(({ draft }) => draft.categoryKey === "salary" && draft.date === duplicateSalary.date);
            if (match) patch(match.draft.draftId, { categoryKey: "other_income" });
          }}>{lang === "ar" ? "تغيير التصنيف إلى دخل إضافي" : "Change to additional income"}</Button>
        </div>
      )}

      {recovery && (
        <ChannelTransferRecovery
          t={t}
          conflicts={recovery.conflicts}
          channels={spendingChannels}
          date={recovery.date}
          onConfirmed={() => {
            setRecovery(null);
            setError(null);
          }}
        />
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row">
        <Button type="button" variant="outline" className="h-12 sm:w-32" onClick={onCancel} disabled={submitting}>
          {t.cancel}
        </Button>
        <Button
          type="button"
          className="h-12 text-base sm:flex-1"
          onClick={() => void confirm()}
          disabled={submitting || rows.length === 0}
          aria-busy={submitting}
        >
          <CheckIcon aria-hidden />
          {submitting ? t.confirming : t.confirm}
        </Button>
      </div>
    </section>
  );
}
