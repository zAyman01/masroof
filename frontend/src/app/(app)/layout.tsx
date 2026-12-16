"use client";

import { RegisterSW } from "@/components/pwa/RegisterSW";
import { AppShell } from "@/components/shell/AppShell";
import { useDict } from "@/lib/use-dict";
import { useProfile } from "@/lib/use-profile";
import { useSpendingChannelsQuery } from "@/store/api";

export default function AppLayout({ children }: LayoutProps<"/">) {
  const t = useDict();
  const profile = useProfile();
  const { data: channels } = useSpendingChannelsQuery(undefined, { skip: !profile });
  return (
    <AppShell t={t} hasProfile={profile !== null} hasSpendingChannels={(channels?.spendingChannels.length ?? 0) > 0}>
      <RegisterSW />
      {children}
    </AppShell>
  );
}
