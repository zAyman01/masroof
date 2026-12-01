import { NavBar } from "@/components/NavBar";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";
import { loadProfile } from "@/lib/profile";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const profile = await loadProfile();
  const t = dict(await resolveLang());
  return (
    <>
      <NavBar t={t} hasProfile={profile !== null} />
      <main id="main" className="mx-auto w-full max-w-2xl flex-1 px-4 pt-6 pb-28 sm:px-6 sm:pb-16">
        {children}
      </main>
    </>
  );
}
