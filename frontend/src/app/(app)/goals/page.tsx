import { Settle } from "@/components/motion/Settle";
import { redirect } from "next/navigation";
import { GoalCard } from "@/components/GoalCard";
import { GoalForm } from "@/components/GoalForm";
import { backendFetch } from "@/lib/backend";
import type { ChannelOverview } from "@/lib/channels";
import { fill } from "@/lib/insights";
import { dict } from "@/lib/i18n";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";
import { formatMoney } from "@masroof/domain/money";
import type { GoalView } from "@/services/goals";

export const dynamic = "force-dynamic";

export default async function GoalsPage() {
  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const lang = profile.language;
  const t = dict(lang);
  const today = todayCairo();
  const [data, overview] = await Promise.all([
    backendFetch<{ goals: GoalView[] }>(`/api/goals?today=${today}`),
    backendFetch<ChannelOverview>("/api/spending-channels/overview"),
  ]);
  const money = (piasters: number) => formatMoney(piasters, lang);
  const needById = new Map(overview.goals.map((goal) => [goal.id, goal]));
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

      {data.goals.length === 0 ? (
        <p className="border-y border-dashed border-rule py-5 font-hand text-2xl text-ink-2">{t.goalsEmpty}</p>
      ) : (
        <ul className="divide-y-2 divide-dashed divide-rule [&>li]:py-8 [&>li:first-child]:pt-2">
          {data.goals.map((g, i) => (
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
