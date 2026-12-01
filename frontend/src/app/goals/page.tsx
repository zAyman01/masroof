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
      <header className="space-y-2">
        <h1 className="text-2xl font-bold leading-snug sm:text-3xl">{t.goalsTitle}</h1>
        <p className="max-w-prose text-sm text-muted-foreground">{t.goalsIntro}</p>
      </header>
      {data.goals.length === 0 ? (
        <p className="rounded-2xl bg-card p-5 text-sm text-muted-foreground ring-1 ring-border">{t.goalsEmpty}</p>
      ) : (
        <ul className="space-y-4">
          {data.goals.map((g) => (
            <li key={g.id}>
              <GoalCard goal={g} t={t} lang={lang} />
            </li>
          ))}
        </ul>
      )}
      <GoalForm t={t} today={today} />
    </div>
  );
}
