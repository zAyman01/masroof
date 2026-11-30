import { redirect } from "next/navigation";
import { AddView } from "@/components/AddView";
import { getCategories } from "@/db/categories";
import { getDb } from "@/db/client";
import { toOptions } from "@/lib/category-options";
import { dict } from "@/lib/i18n";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";

export const dynamic = "force-dynamic";

export default function AddPage() {
  const profile = loadProfile();
  if (!profile) redirect("/setup");
  const categories = toOptions(getCategories(getDb()));
  return <AddView t={dict(profile.language)} lang={profile.language} categories={categories} today={todayCairo()} />;
}
