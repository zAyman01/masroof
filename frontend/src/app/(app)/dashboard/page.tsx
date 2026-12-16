"use client";

import { DashboardView, type InsightsSlice } from "@/components/dashboard/DashboardView";
import { todayCairo } from "@/lib/today";
import { useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { useDashboardQuery, useInsightsQuery } from "@/store/api";

const CAIRO_HOUR = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "numeric", hourCycle: "h23" });

export default function DashboardPage() {
  const profile = useRequireProfile();
  const lang = useLang();
  const today = todayCairo();
  const { data } = useDashboardQuery({ today }, { skip: !profile });
  const { data: insights } = useInsightsQuery({ today }, { skip: !profile });
  if (!profile || !data) return null;
  const slice: InsightsSlice = { findings: insights?.findings ?? [], categories: insights?.categories ?? [] };
  return (
    <DashboardView data={data} insights={slice} name={profile.name} lang={lang} today={today} hour={Number(CAIRO_HOUR.format(new Date()))} userId={profile.id} />
  );
}
