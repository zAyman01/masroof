import { Settle } from "@/components/motion/Settle";
import { redirect } from "next/navigation";
import { GoalCard } from "@/components/GoalCard";
import { GoalForm } from "@/components/GoalForm";
import { backendFetch } from "@/lib/backend";
import { dict } from "@/lib/i18n";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";
import type { GoalView } from "@/services/goals";

export const dynamic = "force-dynamic";

export default async function GoalsPage() {
  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const lang = profile.language;
  const t = dict(lang);
  const today = todayCairo();
  const data = await backendFetch<{ goals: GoalView[] }>(`/api/goals?today=${today}`);

  return (
    <div className="space-y-6">
      <header className="space-y-2 border-b-[3px] border-double border-ink pb-3">
        <h1 className="font-display text-[clamp(1.875rem,4.8vw,2.75rem)] leading-tight font-bold">{t.goalsTitle}</h1>
        <p className="max-w-prose text-ink-2">{t.goalsIntro}</p>
      </header>
      {data.goals.length === 0 ? (
        <p className="border-y border-dashed border-rule py-5 font-hand text-2xl text-ink-2">{t.goalsEmpty}</p>
      ) : (
        <ul className="space-y-4">
          {data.goals.map((g, i) => (
            <Settle as="li" inView i={i % 3} key={g.id}>
              <GoalCard goal={g} t={t} lang={lang} />
            </Settle>
          ))}
        </ul>
      )}
      <GoalForm t={t} today={today} />
    </div>
  );
}
