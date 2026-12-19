import Link from "next/link";
import { ChevronRightIcon, PlusIcon } from "lucide-react";
import { Settle } from "@/components/motion/Settle";
import { formatMoney } from "@masroof/domain/money";
import { localDigits, type Dict, type Lang } from "@/lib/i18n";
import { fill } from "@/lib/insights";
import { spendRatio } from "@/lib/ledger-groups";
import { cn } from "@/lib/utils";

export type LedgerPeriodCard = {
  key: string;
  label: string;
  href: string;
  count: number;
  spent: number;
  income: number;
};

/** Double-ruled ledger book header matching DashboardView, with a quick Add Expense action. */
export function LedgerHeader({
  title,
  subtitle,
  kicker,
  t,
}: {
  title: string;
  subtitle?: string;
  kicker?: string;
  t: Dict;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-5 gap-y-3 border-b-[3px] border-double border-ink pb-3.5">
      <div className="space-y-1.5">
        {kicker && <p className="num text-sm font-medium text-ink-2">{kicker}</p>}
        <h1 className="page-title">
          {title}
        </h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      <Link
        href="/ask"
        className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-md bg-green px-4 text-sm font-bold text-paper shadow-[0_3px_0_color-mix(in_srgb,var(--green)_55%,#000)] outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px motion-reduce:transition-none"
      >
        <PlusIcon className="size-4" aria-hidden />
        {t.addEntry}
      </Link>
    </header>
  );
}

/** Compact summary strip of record count, total spent, total income, and net balance for the active scope. */
export function LedgerSummaryStrip({
  count,
  spent,
  income,
  net,
  t,
  lang,
}: {
  count: number;
  spent: number;
  income: number;
  net: number;
  t: Dict;
  lang: Lang;
}) {
  const money = (v: number) => formatMoney(v, lang);
  const netSigned = `${net > 0 ? "+" : net < 0 ? "−" : ""}${money(Math.abs(net))}`;
  return (
    <dl className="grid grid-cols-2 gap-4 border-b border-rule pb-4 sm:grid-cols-4">
      <div className="space-y-0.5">
        <dt className="text-xs font-medium text-ink-2">{t.recordsTitle}</dt>
        <dd className="num truncate font-display text-lg font-bold text-ink sm:text-xl">
          {fill(t.filterCount, { n: localDigits(count, lang) })}
        </dd>
      </div>
      <div className="space-y-0.5">
        <dt className="text-xs font-medium text-ink-2">{t.ledgerSpent}</dt>
        <dd className="num truncate font-display text-lg font-bold text-ink sm:text-xl">{money(spent)}</dd>
      </div>
      <div className="space-y-0.5">
        <dt className="text-xs font-medium text-ink-2">{t.ledgerIncome}</dt>
        <dd className={cn("num truncate font-display text-lg font-bold sm:text-xl", income > 0 ? "text-green" : "text-ink")}>
          {income > 0 ? "+" : ""}
          {money(income)}
        </dd>
      </div>
      <div className="space-y-0.5">
        <dt className="text-xs font-medium text-ink-2">{t.ledgerNet}</dt>
        <dd className={cn("num truncate font-display text-lg font-bold sm:text-xl", net > 0 && "text-green", net < 0 && "text-margin")}>
          {netSigned}
        </dd>
      </div>
    </dl>
  );
}

/**
 * Responsive grid of ruled-notebook cards for non-empty calendar years or months, newest first.
 * Uses `sheet ruled pad-margin` so the double red margin lines frame each card cleanly without overlapping text.
 */
export function LedgerPeriods({
  title,
  emptyText,
  items,
  t,
  lang,
}: {
  title: string;
  emptyText: string;
  items: LedgerPeriodCard[];
  t: Dict;
  lang: Lang;
}) {
  return (
    <section aria-labelledby="periods-title" className="space-y-4">
      <h2 id="periods-title" className="kicker">
        {title}
      </h2>
      {items.length === 0 ? (
        <p className="border-y border-dashed border-rule py-5 font-hand text-2xl text-ink-2">{emptyText}</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {items.map((item, i) => {
            const net = item.income - item.spent;
            const over = item.spent > item.income && item.income > 0;
            const ratio = spendRatio(item.spent, item.income);
            const money = (v: number) => formatMoney(v, lang);
            return (
              <Settle as="li" inView i={i % 4} key={item.key}>
                <Link
                  href={item.href}
                  className="sheet ruled pad-margin group block space-y-3 border border-rule/80 py-5 pe-5 outline-none transition-[transform,border-color] duration-200 hover:-translate-y-0.5 hover:border-green/60 focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <span className="block font-display text-3xl leading-tight font-bold text-ink transition-colors group-hover:text-green">
                        {item.label}
                      </span>
                      <span className="num inline-block font-hand text-base text-ink-2">
                        {fill(t.filterCount, { n: localDigits(item.count, lang) })}
                      </span>
                    </div>
                    <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-rule bg-paper-2/60 text-ink-2 transition-colors group-hover:border-green/50 group-hover:bg-green-soft group-hover:text-green">
                      <ChevronRightIcon
                        className="size-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                        aria-hidden
                      />
                    </span>
                  </div>

                  <div aria-hidden className="h-2 w-full overflow-hidden rounded-full bg-paper-2">
                    <div
                      className={cn("h-full rounded-full transition-[width] duration-500", over ? "bg-margin" : "bg-green")}
                      style={{ width: `${ratio}%` }}
                    />
                  </div>

                  <dl className="num grid grid-cols-1 gap-2 border-t border-rule/80 pt-2.5 text-xs min-[380px]:grid-cols-3">
                    <div className="min-w-0">
                      <dt className="text-ink-2">{t.ledgerSpent}</dt>
                      <dd className="truncate font-semibold text-ink" title={money(item.spent)}>
                        {money(item.spent)}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-ink-2">{t.ledgerIncome}</dt>
                      <dd className={cn("truncate font-semibold", item.income > 0 ? "text-green" : "text-ink")} title={money(item.income)}>
                        {item.income > 0 ? "+" : ""}
                        {money(item.income)}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-ink-2">{t.ledgerNet}</dt>
                      <dd className={cn("truncate font-semibold", net > 0 && "text-green", net < 0 && "text-margin")} title={money(Math.abs(net))}>
                        {net > 0 ? "+" : net < 0 ? "−" : ""}
                        {money(Math.abs(net))}
                      </dd>
                    </div>
                  </dl>
                </Link>
              </Settle>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Breadcrumb navigation above nested `/ledger/[year]` and `/ledger/[year]/[month]` pages. */
export function LedgerBreadcrumb({
  items,
  label,
}: {
  items: { label: string; href?: string }[];
  label: string;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-1.5 text-sm text-ink-2">
      {items.map((item, i) => (
        <span key={`${item.label}-${i}`} className="inline-flex items-center gap-1.5">
          {i > 0 && (
            <ChevronRightIcon className="size-3.5 text-ink-2/70 rtl:rotate-180" aria-hidden />
          )}
          {item.href ? (
            <Link
              href={item.href}
              className="rounded-sm px-1 py-0.5 font-medium text-green underline decoration-margin/60 underline-offset-4 outline-none hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {item.label}
            </Link>
          ) : (
            <span aria-current="page" className="font-semibold text-ink">
              {item.label}
            </span>
          )}
        </span>
      ))}
    </nav>
  );
}
