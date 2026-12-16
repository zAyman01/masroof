"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AskView } from "@/components/ask/AskView";
import { todayCairo } from "@/lib/today";
import { useDict, useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { useCategoriesQuery, useSpendingChannelsQuery } from "@/store/api";

export default function AskPage() {
  // useSearchParams needs a Suspense boundary in a prerendered route.
  return (
    <Suspense fallback={null}>
      <AskInner />
    </Suspense>
  );
}

function AskInner() {
  const profile = useRequireProfile();
  const lang = useLang();
  const t = useDict();
  const searchParams = useSearchParams();
  const { data: categoriesData } = useCategoriesQuery(undefined, { skip: !profile });
  const { data: channelsData } = useSpendingChannelsQuery(undefined, { skip: !profile });
  if (!profile || !categoriesData || !channelsData) return null;
  return (
    <AskView
      t={t}
      lang={lang}
      categories={categoriesData.categories}
      spendingChannels={channelsData.spendingChannels}
      defaultChannelId={channelsData.lastUsedChannelId}
      today={todayCairo()}
      userId={profile.id}
      initialChatId={searchParams.get("chat")}
    />
  );
}
