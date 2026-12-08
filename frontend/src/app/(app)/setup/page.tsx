import { backendFetch, BackendError } from "@/lib/backend";
import type { CategoryOption } from "@/lib/category-options";
import { ConnectTelegram } from "@/components/ConnectTelegram";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { SetupForm, type SetupInitial } from "@/components/SetupForm";
import { piastersToEgpText } from "@/lib/drafts";
import type { SetupIncomeSplit } from "@/components/SetupForm";
import { dict } from "@/lib/i18n";
import { resolveLang } from "@/lib/lang";
import { foldText } from "@masroof/domain/text";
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
      const [s, channelSetup, { recurringChannelSplits }] = await Promise.all([
        backendFetch<{ name: string; language: "ar" | "en"; salary: number; payDay: number; fixedItems: Array<{ name: string; categoryKey: string; expected: number }> }>(
          "/api/settings",
        ),
        backendFetch<{ spendingChannels: { id: number; kindName: string }[]; incomeReceivingChannelId: number | null }>("/api/spending-channels"),
        backendFetch<{ recurringChannelSplits: Array<{ sourceChannelId: number; mode: "percentage" | "flat_amount"; destinations: Array<{ channelId: number; shareBasisPoints?: number; flatAmount?: number }> }> }>(
          "/api/recurring-channel-splits",
        ),
      ]);
      const spendingChannels = channelSetup.spendingChannels;
      const kindNameById = new Map(spendingChannels.map((channel) => [channel.id, channel.kindName]));
      const incomeReceivingChannelId = channelSetup.incomeReceivingChannelId;
      const receivingChannel = spendingChannels.find((channel) => channel.id === incomeReceivingChannelId);
      const savedSplit = recurringChannelSplits.find((split) => split.sourceChannelId === incomeReceivingChannelId);
      const incomeSourceKey = receivingChannel ? foldText(receivingChannel.kindName) : undefined;
      const incomeSplit: SetupIncomeSplit | undefined = savedSplit && incomeSourceKey
        ? {
            sourceKey: incomeSourceKey,
            mode: savedSplit.mode,
            destinations: savedSplit.destinations
              .filter((destination) => kindNameById.has(destination.channelId))
              .map((destination) => ({
                key: foldText(kindNameById.get(destination.channelId) ?? ""),
                value:
                  savedSplit.mode === "percentage" ? String((destination.shareBasisPoints ?? 0) / 100) : piastersToEgpText(destination.flatAmount ?? 0),
              })),
          }
        : undefined;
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
        incomeSourceKey,
        incomeSplit,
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
