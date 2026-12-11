import { RegisterSW } from "@/components/pwa/RegisterSW";
import { AppShell } from "@/components/shell/AppShell";
import { backendFetch } from "@/lib/backend";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";
import { loadProfile } from "@/lib/profile";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const profile = await loadProfile();
  const t = dict(await resolveLang());
  const { spendingChannels } = profile
    ? await backendFetch<{ spendingChannels: Array<{ id: number }> }>("/api/spending-channels")
    : { spendingChannels: [] };
  return (
    <AppShell t={t} hasProfile={profile !== null} hasSpendingChannels={spendingChannels.length > 0}>
      <RegisterSW />
      {children}
    </AppShell>
  );
}
