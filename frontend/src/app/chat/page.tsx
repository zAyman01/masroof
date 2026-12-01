import { redirect } from "next/navigation";
import { ChatThread } from "@/components/ChatThread";
import { backendFetch } from "@/lib/backend";
import type { CategoryOption } from "@/lib/category-options";
import { dict } from "@/lib/i18n";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";

export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const lang = profile.language;
  const t = dict(lang);
  const { categories } = await backendFetch<{ categories: CategoryOption[] }>("/api/categories");
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold leading-snug sm:text-3xl">{t.chatTitle}</h1>
        <p className="max-w-prose text-sm text-muted-foreground">{t.chatIntro}</p>
      </header>
      <ChatThread t={t} lang={lang} categories={categories} today={todayCairo()} />
    </div>
  );
}
