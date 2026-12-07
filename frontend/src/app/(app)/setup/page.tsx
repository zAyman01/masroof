import { backendFetch, BackendError } from "@/lib/backend";
import type { CategoryOption } from "@/lib/category-options";
import { ConnectTelegram } from "@/components/ConnectTelegram";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { SetupForm, type SetupInitial } from "@/components/SetupForm";
import { piastersToEgpText } from "@/lib/drafts";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";
import { loadProfile } from "@/lib/profile";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const profile = await loadProfile();
  const { categories } = await backendFetch<{ categories: CategoryOption[] }>("/api/categories");
  const fixedCategories = categories.filter((c) => c.kind === "expense" && c.nature === "fixed");
  const lang = await resolveLang();

  let initial: SetupInitial | null = null;
  if (profile) {
    try {
      const [s, { spendingChannels }] = await Promise.all([
        backendFetch<{ name: string; language: "ar" | "en"; salary: number; payDay: number; fixedItems: Array<{ name: string; categoryKey: string; expected: number }> }>(
          "/api/settings",
        ),
        backendFetch<{ spendingChannels: { kindName: string }[] }>("/api/spending-channels"),
      ]);
      initial = {
        name: s.name,
        language: s.language,
        salary: piastersToEgpText(s.salary),
        payDay: String(s.payDay),
        fixedItems: s.fixedItems.map((i) => ({
          name: i.name,
          categoryKey: i.categoryKey,
          expected: piastersToEgpText(i.expected),
        })),
        spendingChannels,
      };
    } catch (e) {
      if (!(e instanceof BackendError && e.status === 404)) throw e;
    }
  }

  const t = dict(lang);
  return (
    <div className="space-y-8">
      {profile && <InstallPrompt t={t} />}
      {profile && <ConnectTelegram lang={lang} />}
      <SetupForm t={t} lang={lang} initial={initial} fixedCategories={fixedCategories} />
    </div>
  );
}
