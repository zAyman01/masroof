"use client";

import { Settle } from "@/components/motion/Settle";
import { GoalCard } from "@/components/GoalCard";
import { GoalForm } from "@/components/GoalForm";
import { fill } from "@/lib/insights";
import { todayCairo } from "@/lib/today";
import { useDict, useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { formatMoney } from "@masroof/domain/money";
import { useChannelOverviewQuery, useGoalsQuery } from "@/store/api";

export default function GoalsPage() {
  const profile = useRequireProfile();
  const lang = useLang();
  const t = useDict();
  const today = todayCairo();
  const { data } = useGoalsQuery({ today }, { skip: !profile });
  const { data: overview } = useChannelOverviewQuery({}, { skip: !profile });
  if (!profile || !overview) return null;
  const goals = data?.goals ?? [];
  const money = (piasters: number) => formatMoney(piasters, lang);  const needById = new Map(overview.goals.map((goal) => [goal.id, goal]));
  const savingsChannels = overview.channels
    .filter((channel) => !channel.archived)
    .map((channel) => ({ id: channel.channelId, kindName: channel.kindName }));

  return (
    <div className="space-y-8">
      <header className="page-head">
        <h1 className="page-title">{t.goalsTitle}</h1>
        <p className="page-subtitle">{t.goalsIntro}</p>
      </header>

      {overview.goals.length > 0 && (
        <div className="space-y-2">
          <p className="font-hand text-2xl">
            {t.goalNeedPerMonth}: <span className="num font-sans text-xl">{money(overview.goalNeed.totalMonthly)}</span>
          </p>
          <p
            className={
              overview.goalNeed.warning
                ? "w-fit -rotate-[0.4deg] bg-note px-3 py-2 font-hand text-lg text-note-ink shadow-[var(--shadow-1)]"
                : "font-hand text-lg text-ink-2"
            }
          >
            {fill(t.goalNeedSummary, {
              need: money(overview.goalNeed.totalMonthly),
              available: money(overview.goalNeed.monthlyAvailable),
            })}
          </p>
        </div>
      )}

      {goals.length === 0 ? (
        <p className="border-y border-dashed border-rule py-5 font-hand text-2xl text-ink-2">{t.goalsEmpty}</p>
      ) : (
        <ul className="divide-y-2 divide-dashed divide-rule [&>li]:py-8 [&>li:first-child]:pt-2">
          {goals.map((g, i) => (
            <Settle as="li" inView i={i % 3} key={g.id}>
              <GoalCard goal={g} need={needById.get(g.id)} unattributed={overview.savings.unattributed} t={t} lang={lang} />
            </Settle>
          ))}
        </ul>
      )}
      <GoalForm t={t} today={today} savingsChannels={savingsChannels} />
    </div>
  );
}
