"use client";

import Link from "next/link";
import { BookOpenIcon } from "lucide-react";
import { Money } from "@/components/Money";
import { namedDate } from "@/lib/installments";
import type { Dict, Lang } from "@/lib/i18n";
import { useDebtsQuery, useInstallmentsQuery } from "@/store/api";

/**
 * Home's taped note for the next due: an installment plan's payment or a scheduled debt's due,
 * whichever comes first. It opens the Daftar. Renders nothing when nothing is due.
 */
export function NextDue({ today, t, lang }: { today: string; t: Dict; lang: Lang }) {
  const { data } = useInstallmentsQuery({ today });
  const { data: debts } = useDebtsQuery({ today });
  const plan = data?.nextDue ?? null;
  const debt = debts?.nextDue ?? null;
  const next =
    plan && (!debt || plan.dueDate <= debt.dueDate)
      ? { name: plan.planName, dueDate: plan.dueDate, amount: plan.amount }
      : debt
        ? { name: debt.debtName, dueDate: debt.dueDate, amount: debt.amount }
        : null;
  if (!next) return null;
  const contribution = plan && (!debt || plan.dueDate <= debt.dueDate) && data?.plans?.find(item => item.id === plan.planId)?.gameya;
  return (
    <Link
      href="/daftar"
      className="paper-stock-2 relative mt-5 block w-full max-w-sm rotate-[0.6deg] px-4 py-3 shadow-[var(--shadow-1)] transition-transform hover:-translate-y-0.5"
    >
      <span aria-hidden className="tape -top-2 start-8 -rotate-3" />
      <span className="kicker flex items-center gap-1.5 text-sm">
        <BookOpenIcon className="size-4" aria-hidden />
        {contribution ? t.gameyaDue : t.daftarNextOnHome}
      </span>
      <b className="font-hand text-xl">{next.name}</b>
      <span className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm">
        <Money value={next.amount} lang={lang} className="font-semibold" />
        <span className="text-ink-2">
          {t.daftarHomeDue} <bdi>{namedDate(next.dueDate, lang)}</bdi>
        </span>
      </span>
    </Link>
  );
}
