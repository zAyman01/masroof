"use client";

import Link from "next/link";
import { BookOpenIcon } from "lucide-react";
import { Money } from "@/components/Money";
import { QueryStatus } from "@/components/QueryStatus";
import { namedDate } from "@/lib/installments";
import type { Dict, Lang } from "@/lib/i18n";
import type { DebtsDto } from "@/services/debts";
import type { DaftarDto } from "@/services/installments";
import { availablePlans, nextPlanDue, nextStatement, type StatementList } from "@/services/statements";
import { useDebtsQuery, useInstallmentsQuery, useStatementsQuery } from "@/store/api";

function earliestDue({ plans }: DaftarDto, { nextDue: debt }: DebtsDto, { statements }: StatementList, t: Dict) {
  const plan = nextPlanDue(availablePlans(plans, statements));
  const bill = nextStatement(statements);
  const planFirst = plan && (!debt || plan.dueDate <= debt.dueDate);
  const direct = planFirst ? plan : debt;
  if (bill && (!direct || bill.dueDate <= direct.dueDate)) {
    return { name: t.statementTitle, dueDate: bill.dueDate, amount: bill.amount, heading: t.statementNext, href: "/daftar#statements" };
  }
  if (planFirst) {
    const contribution = plans.find((entry) => entry.id === plan.planId)?.gameya;
    const heading = contribution ? t.gameyaDue : t.daftarNextOnHome;
    return { name: plan.planName, dueDate: plan.dueDate, amount: plan.amount, heading, href: "/daftar" };
  }
  if (!debt) return null;
  return { name: debt.debtName, dueDate: debt.dueDate, amount: debt.amount, heading: t.daftarNextOnHome, href: "/daftar" };
}

/** A missing statement can make a plan look payable twice, so compare only complete lists. */
export function NextDue({ today, t, lang }: { today: string; t: Dict; lang: Lang }) {
  const installments = useInstallmentsQuery({ today });
  const debts = useDebtsQuery({ today });
  const bills = useStatementsQuery();
  const sources = [
    [t.daftarSection, installments],
    [t.debtSection, debts],
    [t.statementTitle, bills],
  ] as const;
  if (!installments.currentData || !debts.currentData || !bills.currentData || sources.some(([, query]) => query.isError)) {
    return <QueryStatus lang={lang} requests={sources} />;
  }
  const next = earliestDue(installments.currentData, debts.currentData, bills.currentData, t);
  if (!next) return null;
  return (
    <Link
      href={next.href}
      className="paper-stock-2 relative mt-5 block w-full max-w-sm rotate-[0.6deg] px-4 py-3 shadow-[var(--shadow-1)] transition-transform hover:-translate-y-0.5"
    >
      <span aria-hidden className="tape -top-2 start-8 -rotate-3" />
      <span className="kicker flex items-center gap-1.5 text-sm">
        <BookOpenIcon className="size-4" aria-hidden />
        {next.heading}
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
