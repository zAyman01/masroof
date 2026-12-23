"use client";

import { Link2, PencilLine, UserRound } from "lucide-react";
import { Money } from "@/components/Money";
import { Button } from "@/components/ui/button";
import { debtBalance } from "@/lib/debts";
import { namedDate } from "@/lib/installments";
import type { Dict, Lang } from "@/lib/i18n";
import type { PersonalDebtDto } from "@/services/debts";

/**
 * One debt on the Daftar: what it was owed for, what was repaid and what is left.
 *
 * There is no due date, no payment count and no progress strip: an undated debt never holds
 * spending room back, so the card only shows what was owed, what came back and what is still
 * owed. The repayment history is the list of the expenses that paid it.
 */
export function DebtCard({
  debt,
  t,
  lang,
  onPay,
  onLink,
  onUnlink,
}: {
  debt: PersonalDebtDto;
  t: Dict;
  lang: Lang;
  onPay: (debtId: number) => void;
  onLink: (debtId: number) => void;
  onUnlink: (repaymentId: number) => void;
}) {
  const balance = debtBalance(debt);
  return (
    <article className="border-b border-rule py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="flex items-center gap-2 font-hand text-2xl">
          <UserRound className="size-5 text-blue" aria-hidden />
          {debt.name}
        </h2>
        <p className="text-sm text-ink-2">
          {t.debtRemaining} <strong className="text-base text-ink"><Money value={balance.left} lang={lang} /></strong>
        </p>
      </div>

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

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        {balance.settled ? (
          <span className="stamp">{t.debtSettled}</span>
        ) : (
          <span className="text-sm text-ink-2">{t.debtNoReserve}</span>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" className="h-11" onClick={() => onPay(debt.id)}>
            <PencilLine aria-hidden />
            {t.debtRecord}
          </Button>
          <Button variant="outline" className="h-11" onClick={() => onLink(debt.id)}>
            <Link2 aria-hidden />
            {t.debtLink}
          </Button>
        </div>
      </div>
    </article>
  );
}
