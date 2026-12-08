import Link from "next/link";
import { redirect } from "next/navigation";
import { ChannelCyclePanel } from "@/components/dashboard/ChannelCyclePanel";
import type { SpendingChannelOption } from "@/components/SpendingChannelPicker";
import { backendFetch } from "@/lib/backend";
import { dict } from "@/lib/i18n";
import { loadProfile } from "@/lib/profile";
import { todayCairo } from "@/lib/today";

export const dynamic = "force-dynamic";

export default async function ChannelsPage() {
  const profile = await loadProfile();
  if (!profile) redirect("/setup");
  const { spendingChannels } = await backendFetch<{ spendingChannels: SpendingChannelOption[] }>("/api/spending-channels");
  const lang = profile.language;
  const t = dict(lang);

  return (
    <div className="space-y-6">
      <header className="page-head">
        <h1 className="page-title">{t.channels}</h1>
        <p className="page-subtitle">{t.channelsIntro}</p>
      </header>
      {spendingChannels.length === 0 ? (
        <section className="sheet ruled pad-margin space-y-4 py-8">
          <h2 className="font-hand text-3xl text-green">{t.noSpendingChannels}</h2>
          <p className="text-ink-2">{t.noSpendingChannelsBody}</p>
          <Link className="inline-flex h-11 items-center rounded-md border border-rule px-4 font-semibold" href="/setup">
            {t.navSetup}
          </Link>
        </section>
      ) : (
        <ChannelCyclePanel t={t} lang={lang} today={todayCairo()} />
      )}
    </div>
  );
}
