"use client";

import { DashboardView } from "@/components/dashboard/DashboardView";
import { QueryStatus } from "@/components/QueryStatus";
import { dict } from "@/lib/i18n";
import { todayCairo } from "@/lib/today";
import { useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { useDashboardQuery, useInsightsQuery } from "@/store/api";

const CAIRO_HOUR = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "numeric", hourCycle: "h23" });

export default function DashboardPage() {
  const profile = useRequireProfile();
  const lang = useLang();
  const today = todayCairo();
  const dashboard = useDashboardQuery({ today }, { skip: !profile });
  const insights = useInsightsQuery({ today }, { skip: !profile });
  if (!profile) return null;
  const t = dict(lang);
  return (
    <>
      <QueryStatus lang={lang} requests={[[t.navHome, dashboard], [t.navInsights, insights]]} />
      {dashboard.currentData && (
        <DashboardView
          data={dashboard.currentData}
          insights={insights.currentData}
          name={profile.name}
          lang={lang}
          today={today}
          hour={Number(CAIRO_HOUR.format(new Date()))}
          userId={profile.id}
        />
      )}
    </>
  );
}
