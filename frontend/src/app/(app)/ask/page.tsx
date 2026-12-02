import { redirect } from "next/navigation";
import { AskView } from "@/components/ask/AskView";
import { backendFetch } from "@/lib/backend";
import type { CategoryOption } from "@/lib/category-options";
import { dict } from "@/lib/i18n";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";

export const dynamic = "force-dynamic";

export default async function AskPage() {
  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const { categories } = await backendFetch<{ categories: CategoryOption[] }>("/api/categories");
  return <AskView t={dict(profile.language)} lang={profile.language} categories={categories} today={todayCairo()} />;
}
