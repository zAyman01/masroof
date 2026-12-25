"use client";

import { Link2, PencilLine, UserRound } from "lucide-react";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/button";
import { debtBalance, debtReminderState } from "@/lib/debts";
import { namedDate } from "@/lib/installments";
import { cn } from "@/lib/utils";
import type { Dict, Lang } from "@/lib/i18n";
import type { DebtReceiptDto, PersonalDebtDto } from "@/services/debts";

/**
 * One debt on the Daftar: what it was owed for, what was repaid and what is left.
 *
 * A flexible debt has no due date, no payment count and no progress strip: an undated debt never
 * holds spending room back, so the card only shows what was owed, what came back and what is
 * still owed. A scheduled debt shows its dated dues, the next one and the finish line: the dues
 * that are due hold money back, and the lender can drop the dates they agreed to drop.
 *
 * The repayment history is the list of the expenses that paid the debt, and it never changes when
 * the debt moves between flexible and scheduled repayment.
 *
 * The receipt section is the money actually borrowed: it is a channel inflow, not income, so it
 * never changes the debt's amount or its repayments. One whole receipt is recorded or skipped,
 * and a deleted one can be restored from the history below it.
 */
export function DebtCard({
  debt,
  t,
  lang,
  onPay,
  onEdit,
  today,
  highlighted = false,
  expanded = false,
  onExpand,
  onLink,
  onUnlink,
  onSchedule,
  onWaive,
  onMatchDeposit,
  onConvertReceipt,
  onRecordReceipt,
  onEditReceipt,
  onDeleteReceipt,
  onRestoreReceipt,
  onSkipReceipt,
  receiptSkipped = false,
}: {
  debt: PersonalDebtDto;
  t: Dict;
  lang: Lang;
  onPay: (debtId: number) => void;
  onEdit?: (debtId: number) => void;
  today?: string;
  highlighted?: boolean;
  expanded?: boolean;
  onExpand?: () => void;
  onLink: (debtId: number) => void;
  onUnlink: (repaymentId: number) => void;
  /** Agree a schedule for a flexible debt. */
  onSchedule: (debtId: number) => void;
  /** Remove the dates the lender agreed to drop. */
  onWaive: (debtId: number) => void;
  /** Record the money actually received for this debt. */
  onMatchDeposit: (debtId: number) => void;
  onConvertReceipt: (receiptId: number) => void;
  onRecordReceipt: (debtId: number) => void;
  /** Correct an existing receipt. */
  onEditReceipt: (receipt: DebtReceiptDto) => void;
  /** Soft-delete a receipt: the channel loses the inflow. */
  onDeleteReceipt: (receiptId: number) => void;
  /** Bring a deleted receipt back. */
  onRestoreReceipt: (receiptId: number) => void;
  /** The user does not want to track the receipt now. */
  onSkipReceipt: (debtId: number) => void;
  /** The receipt prompt was skipped for this debt in this session. */
  receiptSkipped?: boolean;
}) {
  const balance = debtBalance(debt);
  const schedule = debt.schedule;
  /** The debt has dates that still stand: it is scheduled, not flexible. */
  const scheduled = schedule !== null && !schedule.flexible;
  const reminder = debtReminderState(debt.repayByDate, today ?? "", balance.settled);
  // Only a date that still owes money can be dropped: a settled one has nothing left to release.
  const liveRows = (schedule?.rows ?? []).filter((row) => !row.waived && row.unpaidAmount > 0);
  // The receipts come newest first: the first live one is the receipt of the debt.
  const receipts = debt.receipts ?? [];
  const liveReceipt = receipts.find((receipt) => !receipt.deleted) ?? null;
  return (
    <article id={`debt-${debt.id}`} className={cn("border-b border-rule py-5 motion-safe:transition-shadow", expanded && "max-h-[55vh] overflow-y-auto overscroll-contain", highlighted && "ring-2 ring-green ring-offset-4 ring-offset-paper")}>
      <details open={expanded}>
      <summary className="min-h-12 cursor-pointer list-none" onClick={(event) => { event.preventDefault(); onExpand?.(); }}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="flex items-center gap-2 font-hand text-2xl">
          <UserRound className="size-5 text-blue" aria-hidden />
          {debt.name}
        </h2>
        <p className="text-sm text-ink-2">
          {t.debtRemaining} <strong className="text-base text-ink"><Money value={balance.left} lang={lang} /></strong>
        </p>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
        {schedule?.nextDue && (
          <span>
            {t.daftarNextUp} · <Money value={schedule.nextDue.amount} lang={lang} /> · <bdi>{namedDate(schedule.nextDue.dueDate, lang)}</bdi>
            {schedule.overdue && <> · <span className="stamp px-1.5 py-0.5 text-xs">{t.daftarOverdue}</span></>}
          </span>
        )}
        {debt.repayByDate && (
          <span>
            {t.debtRepayBy} · <bdi>{namedDate(debt.repayByDate, lang)}</bdi>
            {reminder === "overdue" && <> · <span className="stamp px-1.5 py-0.5 text-xs">{t.debtDeadlineOverdue}</span></>}
            {reminder === "soon" && <> · <span className="text-amber">{t.debtDeadlineSoon}</span></>}
          </span>
        )}
      </div>
      </summary>

      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 border-b border-rule/70 pb-1">
          <dt className="text-ink-2">{t.debtOriginal}</dt>
          <dd className="num"><Money value={balance.owed} lang={lang} /></dd>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 border-b border-rule/70 pb-1">
          <dt className="text-ink-2">{t.debtPaid}</dt>
          <dd className="num"><Money value={balance.paid} lang={lang} /></dd>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 border-b border-rule/70 pb-1">
          <dt className="text-ink-2">{t.debtRemaining}</dt>
          <dd className="num"><Money value={balance.left} lang={lang} /></dd>
        </div>
      </dl>

      {debt.notes && <p className="mt-2 text-sm text-ink-2 wrap-anywhere">{debt.notes}</p>}
      <details className="mt-3">
      <summary className="min-h-11 cursor-pointer border-b border-rule text-sm font-medium">{t.debtDetails}</summary>
      <section className="mt-3" aria-label={t.debtReceiptTitle}>
        <h3 className="text-sm text-ink-2">{t.debtReceiptTitle}</h3>
        {liveReceipt && <p className="text-xs text-ink-2">{t.debtReceiptNotIncome}</p>}
        {receipts.length === 0 && !receiptSkipped && (
          <p className="mt-1 text-sm text-ink-2">{t.debtReceiptPrompt}</p>
        )}
        {receipts.length > 0 && (
          <ul className="mt-1 space-y-1">
            {receipts.map((receipt) => (
              <li
                key={receipt.id}
                className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-rule/70 pb-1 text-sm"
              >
                <span className="num">
                  <Money value={receipt.amount} lang={lang} /> · <bdi>{namedDate(receipt.date, lang)}</bdi> ·{" "}
                  <span className="text-ink-2">{receipt.channelName ?? t.unassigned}</span>
                </span>
                {receipt.note && <span className="w-full text-xs text-ink-2 wrap-anywhere">{receipt.note}</span>}
                <span className="flex flex-wrap items-center gap-1">
                  <span className={receipt.deleted ? "text-ink-2" : "text-green"}>
                    {receipt.deleted ? t.debtReceiptDeletedStatus : t.debtReceiptLiveStatus}
                  </span>
                  {receipt.deleted ? (
                    <Button variant="ghost" className="h-11" onClick={() => onRestoreReceipt(receipt.id)}>
                      {t.debtReceiptRestore}
                    </Button>
                  ) : (
                    <>
                      <Button variant="ghost" className="h-11" onClick={() => onEditReceipt(receipt)}>
                        {t.debtReceiptEdit}
                      </Button>
                      {receipt.transactionId != null && (
                        <Button variant="ghost" className="h-11" onClick={() => onConvertReceipt(receipt.id)}>
                          {t.debtConvert}
                        </Button>
                      )}
                      <Button variant="ghost" className="h-11" onClick={() => onDeleteReceipt(receipt.id)}>
                        {t.debtReceiptDelete}
                      </Button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {liveReceipt === null && (
          <div className="mt-1 flex flex-wrap gap-2">
            <Button variant="outline" className="h-11" onClick={() => onRecordReceipt(debt.id)}>
              {t.debtReceiptRecord}
            </Button>
            <Button variant="outline" className="h-11" onClick={() => onMatchDeposit(debt.id)}>
              {t.debtMatch}
            </Button>
            {receipts.length === 0 && !receiptSkipped && (
              <Button variant="ghost" className="h-11" onClick={() => onSkipReceipt(debt.id)}>
                {t.debtReceiptSkip}
              </Button>
            )}
          </div>
        )}
      </section>

      {schedule && (
        <section className="mt-3">
          <h3 className="text-sm text-ink-2">
            {schedule.flexible ? t.debtFlexible : t.debtScheduleTitle}
          </h3>
          {schedule.flexible ? (
            <p className="mt-1 text-sm text-ink-2">{t.debtNoReserve}</p>
          ) : (
            <>
              <ul className="mt-1 space-y-1">
                {schedule.rows.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-rule/70 pb-1 text-sm"
                  >
                    <span className="num">
                      <bdi>{namedDate(row.dueDate, lang)}</bdi> · <Money value={row.plannedAmount} lang={lang} />
                    </span>
                    <span className="text-ink-2">
                      {row.waived
                        ? t.debtScheduleWaived
                        : row.status === "settled"
                          ? t.daftarSettled
                          : row.status === "partially_paid"
                            ? t.daftarPartial
                            : t.daftarUnpaid}
                      {row.overdue && <span className="stamp ms-2 px-1.5 py-0.5 text-xs">{t.daftarOverdue}</span>}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-sm text-ink-2">
                {t.daftarLast} <bdi>{schedule.finishDate ? namedDate(schedule.finishDate, lang) : "—"}</bdi>
              </p>
            </>
          )}
        </section>
      )}

      {debt.repayments.length > 0 && (
        <section className="mt-3">
          <h3 className="text-sm text-ink-2">{t.debtRepayments}</h3>
          <ul className="mt-1 space-y-1">
            {debt.repayments.map((repayment) => (
              <li
                key={repayment.id}
                className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-rule/70 pb-1 text-sm"
              >
                <span className="num">
                  <Money value={repayment.amount} lang={lang} /> · <bdi>{namedDate(repayment.date, lang)}</bdi>
                </span>
                <span className="text-ink-2">
                  {lang === "ar" ? repayment.categoryNameAr : repayment.categoryNameEn} ·{" "}
                  {repayment.channelName ?? t.unassigned}
                </span>
                <Button variant="ghost" className="h-11" onClick={() => onUnlink(repayment.id)}>
                  {t.debtUnlink}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      </details>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        {balance.settled ? (
          <span className="stamp">{t.debtSettled}</span>
        ) : !scheduled ? (
          <span className="text-sm text-ink-2">{t.debtNoReserve}</span>
        ) : schedule.nextDue ? null : (
          <span className="text-sm text-ink-2">{t.daftarNothingDue}</span>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" className="h-11" onClick={() => onEdit?.(debt.id)}>
            <PencilLine aria-hidden />
            {t.debtEdit}
          </Button>
          {balance.settled ? null : scheduled ? (
            liveRows.length > 0 && (
              <Button variant="ghost" className="h-11" onClick={() => onWaive(debt.id)}>
                {t.debtWaive}
              </Button>
            )
          ) : (
            <Button variant="ghost" className="h-11" onClick={() => onSchedule(debt.id)}>
              {t.debtScheduleAdd}
            </Button>
          )}
          {!balance.settled && (
            <>
              <Button variant="outline" className="h-11" onClick={() => onPay(debt.id)}>
                <PencilLine aria-hidden />
                {t.debtRecord}
              </Button>
              <Button variant="outline" className="h-11" onClick={() => onLink(debt.id)}>
                <Link2 aria-hidden />
                {t.debtLink}
              </Button>
            </>
          )}
        </div>
      </div>
      </details>
    </article>
  );
}
