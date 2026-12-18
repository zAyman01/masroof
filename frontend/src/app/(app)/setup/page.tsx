"use client";

import { ConnectTelegram } from "@/components/ConnectTelegram";
import { CategoryManager } from "@/components/CategoryManager";
import { ChangePasswordForm } from "@/components/auth/ChangePasswordForm";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { SetupForm, type SetupInitial } from "@/components/SetupForm";
import type { SetupIncomeSplit } from "@/components/SetupForm";
import { piastersToEgpText } from "@/lib/drafts";
import { foldText } from "@masroof/domain/text";
import { useDict, useLang } from "@/lib/use-dict";
import { useProfile } from "@/lib/use-profile";
import {
  useCategoriesQuery,
  useProfileQuery,
  useRecurringSplitsQuery,
  useSettingsQuery,
  useSpendingChannelsQuery,
} from "@/store/api";

export default function SetupPage() {
  // The setup page is where a user without a profile lands, so it must not redirect itself.
  const { data: profileData } = useProfileQuery();
  const profile = profileData?.profile ?? null;
  const lang = useLang();
  const t = useDict();
  const { data: categoriesData } = useCategoriesQuery();
  const { data: settingsData } = useSettingsQuery(undefined, { skip: !profile });
  const { data: channelSetup } = useSpendingChannelsQuery(undefined, { skip: !profile });
  const { data: splitsData } = useRecurringSplitsQuery(undefined, { skip: !profile });

  if (!categoriesData) return null;

  let initial: SetupInitial | null = null;
  if (profile && settingsData && channelSetup && splitsData) {
    const s = settingsData;
    const spendingChannels = channelSetup.spendingChannels;
    const kindNameById = new Map(spendingChannels.map((channel) => [channel.id, channel.kindName]));
    const incomeReceivingChannelId = channelSetup.incomeReceivingChannelId;
    const receivingChannel = spendingChannels.find((channel) => channel.id === incomeReceivingChannelId);
    const savedSplit = splitsData.recurringChannelSplits.find((split) => split.sourceChannelId === incomeReceivingChannelId);
    const incomeSourceKey = receivingChannel ? foldText(receivingChannel.kindName) : undefined;
    const incomeSplit: SetupIncomeSplit | undefined =
      savedSplit && incomeSourceKey
        ? {
            sourceKey: incomeSourceKey,
            mode: savedSplit.mode,
            destinations: savedSplit.destinations
              .filter((destination) => kindNameById.has(destination.channelId))
              .map((destination) => ({
                key: foldText(kindNameById.get(destination.channelId) ?? ""),
                value:
                  savedSplit.mode === "percentage"
                    ? String((destination.shareBasisPoints ?? 0) / 100)
                    : piastersToEgpText(destination.flatAmount ?? 0),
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
  }

  return (
    <div className="space-y-8">
      {profile && <InstallPrompt t={t} />}
      {profile && <ConnectTelegram lang={lang} />}
      <SetupForm t={t} lang={lang} initial={initial} categories={categoriesData.categories} />
      {profile && <CategoryManager t={t} categories={categoriesData.categories} />}
      {profile && <ChangePasswordForm t={t} />}
    </div>
  );
}
