"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Link2, X } from "lucide-react";
import { toast } from "sonner";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { catName, type CategoryOption } from "@/lib/category-options";
import { remainingAfterDebtLink } from "@/lib/debts";
import { namedDate } from "@/lib/installments";
import type { Dict, Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  useLazyLinkableDebtExpensesQuery,
  useLinkableDebtExpensesQuery,
  useLinkDebtExpenseMutation,
  useSpendingChannelsQuery,
  useUndoDebtRepaymentMutation,
} from "@/store/api";
import type { LinkableDebtExpenseDto, LinkableDebtExpensesDto, PersonalDebtDto } from "@/services/debts";

/** The candidates, the pages after the first one, and the confirmation. */
function DebtCandidates({
  debt,
  firstPage,
  filters,
  loading,
  t,
  lang,
  onClose,
}: {
  debt: PersonalDebtDto;
  /** The first page of candidates, as the query answered it. */
  firstPage: LinkableDebtExpensesDto | undefined;
  /** The query the pages after the first one are read with. */
  filters: { search?: string; categoryId?: number; channelId?: number | "unassigned"; cursor?: { date: string; id: number } };
  /** The first page is being read. */
  loading: boolean;
  t: Dict;
  lang: Lang;
  onClose: () => void;
}) {
  const [extra, setExtra] = useState<LinkableDebtExpenseDto[]>([]);
  const [loadedCursor, setLoadedCursor] = useState<{ date: string; id: number } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, { isLoading }] = useLinkDebtExpenseMutation();
  const [undo] = useUndoDebtRepaymentMutation();
  const [trigger] = useLazyLinkableDebtExpensesQuery();
  const request = useRef(0);

  const expenses = [...(firstPage?.expenses ?? []), ...extra];
  const nextCursor = extra.length === 0 ? firstPage?.nextCursor ?? null : loadedCursor;
  const chosen = expenses.find((expense) => expense.id === selected) ?? null;
  // The confirmation waits for the list: a choice that is not on screen is not a choice.
  const canConfirm = chosen !== null && chosen.fits && !isLoading && !busy && !loading;
  const remaining = firstPage?.remaining ?? debt.remainingAmount;

  /** The next page. Only the newest answer counts: a filter that moved on wins. */
  async function loadMore(cursor: { date: string; id: number }) {
    const id = request.current + 1;
    request.current = id;
    setBusy(true);
    try {
      const page = await trigger({ debtId: debt.id, ...filters, cursor }).unwrap();
      if (id !== request.current) return;
      setExtra((previous) => [...previous, ...page.expenses]);
      setLoadedCursor(page.nextCursor);
    } catch {
      if (id === request.current) setError(t.debtLinkFailed);
    } finally {
      if (id === request.current) setBusy(false);
    }
  }

  async function confirm() {
    if (!chosen || !canConfirm) return;
    setError(null);
    try {
      const result = await link({ debtId: debt.id, transactionId: chosen.id }).unwrap();
      toast.success(t.debtLinkSaved, {
        action: {
          label: t.undo,
          onClick: () => {
            // The expense was the user's own record: the Undo only removes the link.
            void undo(result.repayment.repaymentId)
              .unwrap()
              .then(() => toast.success(t.daftarLinkUndone))
              .catch(() => toast.error(t.debtLinkFailed));
          },
        },
      });
      onClose();
    } catch (cause) {
      const status = (cause as { status?: number })?.status;
      setError(status === 409 ? t.debtLinkConflict : status === 400 ? t.debtLinkTooBig : t.debtLinkFailed);
    }
  }

  return (
    <>
      {expenses.length === 0 ? (
        <p role="status" className="text-sm text-ink-2">
          {loading || busy ? t.debtLinkLoading : t.debtLinkNone}
        </p>
      ) : (
        <>
          <ul className="max-h-64 space-y-1 overflow-y-auto" aria-label={t.debtLinkTitle}>
            {expenses.map((expense) => {
              const isChosen = selected === expense.id;
              return (
                <li key={expense.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(expense.id);
                      setError(null);
                    }}
                    aria-pressed={isChosen}
                    className={cn(
                      "w-full rounded-sm border p-2 text-start",
                      isChosen ? "border-blue bg-paper-2" : "border-rule hover:bg-paper-2",
                    )}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="num font-medium">
                        <Money value={expense.amount} lang={lang} />
                      </span>
                      <span className="text-sm text-ink-2">
                        <bdi>{namedDate(expense.date, lang)}</bdi>
                      </span>
                    </span>
                    <span className="block text-sm text-ink-2">
                      {lang === "ar" ? expense.categoryNameAr : expense.categoryNameEn} ·{" "}
                      {expense.channelName ?? t.unassigned}
                    </span>
                    {expense.merchantNorm && <span className="block text-sm wrap-anywhere">{expense.merchantNorm}</span>}
                    {expense.note && <span className="block text-sm text-ink-2 wrap-anywhere">{expense.note}</span>}
                    {!expense.fits && <span className="block text-xs text-margin">{t.debtLinkTooBig}</span>}
                    {isChosen && <Check className="mt-1 inline size-4 text-green" aria-hidden />}
                  </button>
                </li>
              );
            })}
          </ul>
          {nextCursor && (
            <Button type="button" variant="outline" className="h-11" aria-busy={busy} onClick={() => void loadMore(nextCursor)}>
              {busy ? t.debtLinkLoading : t.debtLinkLoadMore}
            </Button>
          )}
        </>
      )}

      {chosen && (
        <div className="space-y-1 rounded-sm border border-blue p-3 text-sm">
          <p className="font-medium">{t.debtLinkSelected}</p>
          <p>
            <Money value={chosen.amount} lang={lang} /> · <bdi>{namedDate(chosen.date, lang)}</bdi> ·{" "}
            {lang === "ar" ? chosen.categoryNameAr : chosen.categoryNameEn} · {chosen.channelName ?? t.unassigned}
          </p>
          <p>
            {t.debtLinkRemainingAfter} <Money value={remainingAfterDebtLink(remaining, chosen.amount)} lang={lang} />
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm font-medium text-margin">
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" className="h-11" onClick={() => onClose()}>
          {t.cancel}
        </Button>
        <Button type="button" className="h-11" disabled={!canConfirm} aria-busy={isLoading} onClick={() => void confirm()}>
          <Link2 aria-hidden />
          {isLoading ? t.debtLinkSaving : t.debtLinkConfirm}
        </Button>
      </div>
    </>
  );
}

/**
 * Bottom-sheet to link an expense the user already recorded to a debt.
 *
 * The picker lists the user's own live expenses that pay nothing yet, with their date, amount,
 * category, channel (Unassigned stays visible) and what the expense was for, and it can be
 * searched and filtered. Nothing is matched automatically: the user picks the expense.
 *
 * The whole expense applies to the debt, so it has to fit what the debt still owes. The expense
 * keeps its fields and its channel is not charged again.
 */
export function DebtLinkSheet({
  debt,
  t,
  lang,
  categories,
  onClose,
}: {
  debt: PersonalDebtDto;
  t: Dict;
  lang: Lang;
  categories: CategoryOption[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState<number | "">("");
  const [channelId, setChannelId] = useState<number | "unassigned" | "">("");
  const { data: channelData } = useSpendingChannelsQuery({});
  const channels = channelData?.spendingChannels ?? [];
  const filters = {
    ...(search === "" ? {} : { search }),
    ...(categoryId === "" ? {} : { categoryId }),
    ...(channelId === "" ? {} : { channelId }),
  };
  // The first page of candidates. `currentData` is the answer for the filters on screen: the list
  // never shows the expenses of a filter the user has already left.
  const { currentData, isFetching } = useLinkableDebtExpensesQuery({ debtId: debt.id, ...filters });

  // The search waits a moment, so a word does not cost a request per letter.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchText.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="debt-link-sheet-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close();
      }}
      className="paper-stock m-0 mt-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-md p-0 shadow-(--shadow-2) backdrop:bg-ink/30"
    >
      <div className="space-y-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="debt-link-sheet-title" className="font-hand text-2xl">
              {t.debtLinkTitle}
            </h2>
            <p className="text-sm text-ink-2 wrap-anywhere">{debt.name}</p>
            <p className="text-sm">
              {t.debtRemaining} <Money value={debt.remainingAmount} lang={lang} />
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

        <p className="text-sm text-ink-2">{t.debtLinkIntro}</p>

        <div className="space-y-1.5">
          <Label htmlFor="debt-link-search">{t.daftarLinkSearch}</Label>
          <Input
            id="debt-link-search"
            className="h-11"
            inputMode="search"
            value={searchText}
            placeholder={t.daftarLinkSearchPlaceholder}
            onChange={(event) => setSearchText(event.target.value)}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="debt-link-category">{t.category}</Label>
            <NativeSelect
              id="debt-link-category"
              value={categoryId === "" ? "" : String(categoryId)}
              onChange={(event) => setCategoryId(event.target.value === "" ? "" : Number(event.target.value))}
            >
              <option value="">{t.daftarLinkAll}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {catName(category, lang)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="debt-link-channel">{t.debtPayChannel}</Label>
            <NativeSelect
              id="debt-link-channel"
              value={channelId === "" ? "" : channelId === "unassigned" ? "unassigned" : String(channelId)}
              onChange={(event) => {
                const value = event.target.value;
                setChannelId(value === "" ? "" : value === "unassigned" ? "unassigned" : Number(value));
              }}
            >
              <option value="">{t.daftarLinkAll}</option>
              <option value="unassigned">{t.unassigned}</option>
              {channels.map((channel) => (
                <option key={channel.id} value={channel.id}>
                  {channel.kindName}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>

        {/* The key is the filters: a new filter starts the candidates over. */}
        <DebtCandidates
          key={`${search}|${categoryId}|${channelId}`}
          debt={debt}
          firstPage={currentData}
          filters={filters}
          loading={isFetching}
          t={t}
          lang={lang}
          onClose={onClose}
        />
      </div>
    </dialog>
  );
}
