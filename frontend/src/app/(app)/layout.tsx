"use client";

import { RegisterSW } from "@/components/pwa/RegisterSW";
import { AppShell } from "@/components/shell/AppShell";
import { useDict } from "@/lib/use-dict";
import { useProfileQuery } from "@/store/api";
import { Button } from "@/components/ui/button";

export default function AppLayout({ children }: LayoutProps<"/">) {
  const t = useDict();
  const profile = useProfileQuery();
  if (!profile.data) {
    return <main className="mx-auto max-w-lg space-y-4 px-5 py-12">
      {profile.isError ? <>
        <p role="alert">{t.profileLoadFailed}</p>
        <Button onClick={() => void profile.refetch()}>{t.retry}</Button>
      </> : <p role="status">{t.loadingProfile}</p>}
    </main>;
  }
  return (
    <AppShell t={t} hasProfile={profile.data.profile !== null}>
      <RegisterSW />
      {children}
    </AppShell>
  );
}
