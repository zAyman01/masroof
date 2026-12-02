import { RegisterSW } from "@/components/pwa/RegisterSW";
import { AppShell } from "@/components/shell/AppShell";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";
import { loadProfile } from "@/lib/profile";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const profile = await loadProfile();
  const t = dict(await resolveLang());
  return (
    <AppShell t={t} hasProfile={profile !== null}>
      <RegisterSW />
      {children}
    </AppShell>
  );
}
