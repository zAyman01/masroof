import { getCategories } from "@/db/categories";
import { getDb } from "@/db/client";
import { listFixedItems } from "@/db/repo";
import { SetupForm, type SetupInitial } from "@/components/SetupForm";
import { toOptions } from "@/lib/category-options";
import { dict } from "@/lib/i18n";
import { loadProfile } from "@/lib/profile";
import { piastersToEgpText } from "@/lib/drafts";

export const dynamic = "force-dynamic";

export default function SetupPage() {
  const db = getDb();
  const profile = loadProfile();
  const categories = getCategories(db);
  const fixedCategories = toOptions(categories.filter((c) => c.kind === "expense" && c.nature === "fixed"));
  const keyById = new Map(categories.map((c) => [c.id, c.key]));
  const lang = profile?.language ?? "ar";

  const initial: SetupInitial | null = profile
    ? {
        name: profile.name,
        language: profile.language,
        salary: piastersToEgpText(profile.salary),
        payDay: String(profile.payDay),
        fixedItems: listFixedItems(db, profile.id).map((i) => ({
          name: i.name,
          categoryKey: keyById.get(i.categoryId) ?? "",
          expected: piastersToEgpText(i.expectedAmount),
        })),
      }
    : null;

  return <SetupForm t={dict(lang)} lang={lang} initial={initial} fixedCategories={fixedCategories} />;
}
