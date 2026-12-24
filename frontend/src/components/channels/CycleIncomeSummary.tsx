import Link from "next/link";
import { formatMoney } from "@masroof/domain/money";
import type { ChannelOverview } from "@/lib/channels";
import type { Dict, Lang } from "@/lib/i18n";

export function CycleIncomeSummary({ t, lang, overview }: { t: Dict; lang: Lang; overview: ChannelOverview }) {
  const { totals, allocation } = overview;
  const source = overview.channels.find((channel) => channel.channelId === overview.incomeReceivingChannelId);
  const rows = [
    [t.incomePosted, allocation.salary],
    [t.incomeExtra, totals.income - allocation.salary],
    [t.incomeTotal, totals.income],
    [t.channelSpending, totals.expenses],
    [t.channelRemaining, totals.remaining],
  ] as const;

  return (
    <section className="sheet ruled pad-margin space-y-4 py-5 pe-5" aria-labelledby="cycle-income">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="cycle-income" className="font-display text-2xl font-bold">{t.payCycle}</h2>
        {overview.isCurrent && (
          <Link href="/channels?view=manage" className="inline-flex min-h-11 items-center font-semibold text-green underline">
            {t.incomeManage}
          </Link>
        )}
      </div>
      <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {rows.map(([label, amount]) => (
          <div key={label} className="flex flex-wrap items-baseline justify-between gap-1 sm:block">
            <dt className="text-sm text-ink-2">{label}</dt>
            <dd className="num font-semibold">{formatMoney(amount, lang)}</dd>
          </div>
        ))}
      </dl>
      {source && <p className="text-sm text-ink-2">{t.incomeReceivingChannel} · <bdi>{source.kindName}</bdi></p>}
      {allocation.delayed && <p className="text-sm text-destructive">{t.incomeDelayed}</p>}
    </section>
  );
}
