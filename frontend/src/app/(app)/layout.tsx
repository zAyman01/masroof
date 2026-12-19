"use client";

import { RegisterSW } from "@/components/pwa/RegisterSW";
import { AppShell } from "@/components/shell/AppShell";
import { useDict } from "@/lib/use-dict";
import { useProfile } from "@/lib/use-profile";

export default function AppLayout({ children }: LayoutProps<"/">) {
  const t = useDict();
  const profile = useProfile();
  return (
    <AppShell t={t} hasProfile={profile !== null}>
      <RegisterSW />
      {children}
    </AppShell>
  );
}
