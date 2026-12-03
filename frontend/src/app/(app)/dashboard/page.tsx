import { redirect } from "next/navigation";
import { DashboardView, type InsightsSlice } from "@/components/dashboard/DashboardView";
import { backendFetch } from "@/lib/backend";
import type { DashboardDto } from "@/lib/dashboard";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";

export const dynamic = "force-dynamic";

const CAIRO_HOUR = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "numeric", hourCycle: "h23" });

export default async function DashboardPage() {
  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const today = todayCairo();
  const [data, insights] = await Promise.all([
    backendFetch<DashboardDto>(`/api/dashboard?today=${today}`),
    backendFetch<InsightsSlice>(`/api/insights?today=${today}`).catch((): InsightsSlice => ({ findings: [], categories: [] })),
  ]);
  return (
    <DashboardView data={data} insights={insights} name={profile.name} lang={profile.language} today={today} hour={Number(CAIRO_HOUR.format(new Date()))} userId={profile.id} />
  );
}
