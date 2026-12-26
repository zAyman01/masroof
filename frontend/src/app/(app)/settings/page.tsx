"use client";

import Link from "next/link";
import { ListTreeIcon, ReceiptTextIcon } from "lucide-react";
import { ConnectTelegram } from "@/components/ConnectTelegram";
import { CategoryManager } from "@/components/CategoryManager";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ChangePasswordForm } from "@/components/auth/ChangePasswordForm";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { ProfileSettings } from "@/components/settings/ProfileSettings";
import { PersonalMemorySettings } from "@/components/settings/PersonalMemorySettings";
import { buttonVariants } from "@/components/ui/button";
import { useDict, useLang } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { cn } from "@/lib/utils";
import { useCategoriesQuery } from "@/store/api";

/**
 * Account settings: the profile, language, categories, Telegram, installation and password.
 * Budget customization (channels, the income split, fixed costs) lives on /channels.
 */
export default function SettingsPage() {
  const profile = useRequireProfile();
  const lang = useLang();
  const t = useDict();
  const { data: categoriesData } = useCategoriesQuery(undefined, { skip: !profile });
  if (!profile) return null;

  return (
    <div className="space-y-8">
      <header className="page-head">
        <h1 className="page-title">{t.settingsTitle}</h1>
        <p className="page-subtitle">{t.settingsIntro}</p>
      </header>

      <ProfileSettings t={t} />
      <PersonalMemorySettings t={t} />

      <section className="flex min-h-14 items-center justify-between gap-3 rounded-lg border border-rule bg-paper-2/50 px-4 py-2">
        <span className="font-medium">{t.appearance}</span>
        <ThemeToggle t={t} />
      </section>

      <section className="sheet paper-stock space-y-4 border border-rule p-5 shadow-[var(--shadow-1)] sm:p-6" aria-labelledby="channels-shortcut-title">
        <div className="space-y-1">
          <h2 id="channels-shortcut-title" className="font-display text-2xl font-bold">
            {t.channelsSettingsTitle}
          </h2>
          <p className="text-sm text-ink-2">{t.channelsSettingsBody}</p>
        </div>
        <div className="grid gap-2 sm:flex sm:flex-wrap">
          <Link href="/channels?view=manage" className={cn(buttonVariants({ variant: "outline" }), "h-11 gap-2")}>
            <ListTreeIcon className="size-4" aria-hidden />
            {t.incomeManage}
          </Link>
          <Link href="/channels?view=fixed" className={cn(buttonVariants({ variant: "outline" }), "h-11 gap-2")}>
            <ReceiptTextIcon className="size-4" aria-hidden />
            {t.fixedItems}
          </Link>
        </div>
      </section>

      <InstallPrompt t={t} />
      <ConnectTelegram lang={lang} />
      {categoriesData && <CategoryManager t={t} categories={categoriesData.categories} />}
      <ChangePasswordForm t={t} />
    </div>
  );
}
