import { formatMoney } from "@masroof/domain/money";
import type { ChannelOverview } from "@/lib/channels";
import type { Dict, Lang } from "@/lib/i18n";

/**
 * Per-channel totals for the viewed cycle: cards on phones, the full table from
 * `md` up. Every number is the API's; nothing is recomputed here.
 */
export function ChannelReport({ t, lang, overview }: { t: Dict; lang: Lang; overview: ChannelOverview }) {
  const money = (amount: number) => formatMoney(amount, lang);
  const sourceId = overview.incomeReceivingChannelId;

  return (
    <section className="space-y-3" aria-labelledby="channel-table-title">
      <h2 id="channel-table-title" className="font-display text-2xl font-bold">
        {t.channelReport}
      </h2>

      <ul className="space-y-2 md:hidden">
        {overview.channels.map((channel) => {
          const isSource = channel.channelId === sourceId;
          const shownIncome = isSource ? overview.allocation.sourceRetained : channel.applied;
          const short = !isSource && channel.requested > channel.applied;
          return (
            <li key={channel.channelId} className="rounded-lg border border-rule bg-paper-2/50 p-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 font-semibold">
                  {channel.kindName}
                  {channel.archived && <span className="ms-2 text-xs font-normal text-ink-2">{t.archived}</span>}
                  {isSource && <span className="ms-2 text-xs font-normal text-green">{t.incomeSourceBadge}</span>}
                </span>
                <span className="num shrink-0 font-bold">{money(channel.remaining)}</span>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-ink-2">
                <div className="flex justify-between gap-2">
                  <dt>{t.incomeAllocated}</dt>
                  <dd className="num text-ink">{money(shownIncome)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>{t.transfersIn}</dt>
                  <dd className="num text-ink">{money(channel.transfersIn)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>{t.transfersOut}</dt>
                  <dd className="num text-ink">{money(channel.transfersOut)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>{t.borrowedMoneyIn}</dt>
                  <dd className="num text-ink">{money(channel.borrowedIn)}</dd>
                </div>
                {channel.gameyaIn ? <div className="flex justify-between gap-2"><dt>{t.gameyaChannelIn}</dt><dd className="num">{money(channel.gameyaIn)}</dd></div> : null}
                {channel.statementDebit ? <div className="flex justify-between gap-2"><dt>{t.statementChannelOut}</dt><dd className="num">{money(channel.statementDebit)}</dd></div> : null}
                <div className="flex justify-between gap-2">
                  <dt>{t.channelSpending}</dt>
                  <dd className="num text-ink">{money(channel.expenses)}</dd>
                </div>
              </dl>
              {short && <p className="num mt-1 text-xs text-ink-2">{t.requestedAmount} {money(channel.requested)}</p>}
              {channel.openingBalance > 0 && <p className="num mt-1 text-xs text-ink-2">{t.openingBalance} {money(channel.openingBalance)}</p>}
            </li>
          );
        })}
        <li className="rounded-lg border border-rule p-3">
          <div className="flex items-baseline justify-between gap-2 font-semibold">
            <span>{t.unassigned}</span>
            <span className="num">{money(overview.unassigned.remaining)}</span>
          </div>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-ink-2">
            <div className="flex justify-between gap-2"><dt>{t.income}</dt><dd className="num text-ink">{money(overview.unassigned.income)}</dd></div>
            <div className="flex justify-between gap-2"><dt>{t.channelSpending}</dt><dd className="num text-ink">{money(overview.unassigned.expenses)}</dd></div>
          </dl>
        </li>
        <li className="flex items-baseline justify-between gap-2 rounded-lg border border-rule bg-paper-2/50 p-3 font-bold">
          <span>{t.total}</span>
          <span className="num">{money(overview.totals.remaining)}</span>
        </li>
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-ink-2">
              <th className="p-2 text-start">{t.spendingChannel}</th>
              <th className="p-2 text-end">{t.incomeAllocated}</th>
              <th className="p-2 text-end">{t.transfersIn}</th>
              <th className="p-2 text-end">{t.transfersOut}</th>
              <th className="p-2 text-end">{t.borrowedMoneyIn}</th>
              <th className="p-2 text-end">{t.gameyaChannelIn}</th>
              <th className="p-2 text-end">{t.statementChannelOut}</th>
              <th className="p-2 text-end">{t.channelSpending}</th>
              <th className="p-2 text-end">{t.channelRemaining}</th>
            </tr>
          </thead>
          <tbody>
            {overview.channels.map((channel) => {
              const isSource = channel.channelId === sourceId;
              const shownIncome = isSource ? overview.allocation.sourceRetained : channel.applied;
              const short = !isSource && channel.requested > channel.applied;
              return (
                <tr key={channel.channelId} className="border-t border-dashed border-rule">
                  <td className="p-2 font-medium">
                    {channel.kindName}
                    {channel.archived && <span className="ms-2 text-xs text-ink-2">{t.archived}</span>}
                    {isSource && <span className="ms-2 text-xs text-green">{t.incomeSourceBadge}</span>}
                  </td>
                  <td className="num p-2 text-end">
                    {money(shownIncome)}
                    {short && <span className="ms-1 block text-xs text-ink-2">{t.requestedAmount} {money(channel.requested)}</span>}
                  </td>
                  <td className="num p-2 text-end">{money(channel.transfersIn)}</td>
                  <td className="num p-2 text-end">{money(channel.transfersOut)}</td>
                  <td className="num p-2 text-end">{money(channel.borrowedIn)}</td>
                  <td className="num p-2 text-end">{money(channel.gameyaIn ?? 0)}</td>
                  <td className="num p-2 text-end">{money(channel.statementDebit ?? 0)}</td>
                  <td className="num p-2 text-end">{money(channel.expenses)}</td>
                  <td className="num p-2 text-end font-semibold">
                    {money(channel.remaining)}
                    {channel.openingBalance > 0 && <span className="ms-1 block text-xs text-ink-2">{t.openingBalance} {money(channel.openingBalance)}</span>}
                  </td>
                </tr>
              );
            })}
            <tr className="border-t border-rule">
              <td className="p-2 font-medium">{t.unassigned}</td>
              <td className="num p-2 text-end">{money(overview.unassigned.income)}</td>
              <td className="p-2 text-end">–</td>
              <td className="p-2 text-end">–</td>
              <td className="p-2 text-end">–</td>
              <td className="num p-2 text-end">{money(overview.unassigned.expenses)}</td>
              <td className="num p-2 text-end">{money(overview.unassigned.remaining)}</td>
            </tr>
            <tr className="border-t border-rule font-semibold">
              <td className="p-2">{t.total}</td>
              <td className="num p-2 text-end">{money(overview.totals.income)}</td>
              <td className="p-2 text-end">–</td>
              <td className="p-2 text-end">–</td>
              <td className="num p-2 text-end">{money(overview.totals.borrowedIn)}</td>
              <td className="num p-2 text-end">{money(overview.channels.reduce((n, c) => n + (c.gameyaIn ?? 0), 0))}</td>
              <td className="num p-2 text-end">{money(overview.channels.reduce((n, c) => n + (c.statementDebit ?? 0), 0))}</td>
              <td className="num p-2 text-end">{money(overview.totals.expenses)}</td>
              <td className="num p-2 text-end">{money(overview.totals.remaining)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
