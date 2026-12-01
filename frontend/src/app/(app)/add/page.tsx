import { redirect } from "next/navigation";
import { AddView } from "@/components/AddView";
import { backendFetch } from "@/lib/backend";
import type { CategoryOption } from "@/lib/category-options";
import { dict } from "@/lib/i18n";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";

export const dynamic = "force-dynamic";

export default async function AddPage() {
  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const { categories } = await backendFetch<{ categories: CategoryOption[] }>("/api/categories");
  return <AddView t={dict(profile.language)} lang={profile.language} categories={categories} today={todayCairo()} />;
}
