"use client";

import Link from "next/link";
import { LoadCard, LoadErrorCard } from "@/components/LoadCard";
import { SetupForm } from "@/components/SetupForm";
import { buttonVariants } from "@/components/ui/button";
import { useDict, useLang } from "@/lib/use-dict";
import { cn } from "@/lib/utils";
import { useCategoriesQuery, useProfileQuery } from "@/store/api";

/**
 * First-run onboarding. A user who already has a profile gets a short
 * "you're set up" card instead of the wizard: onboarding saved its data, and
 * editing it belongs to Settings and Channels, never to an empty form.
 */
export default function SetupPage() {
  const t = useDict();
  const lang = useLang();
  const { data: profileData, isError: profileError, isFetching: profileFetching, refetch: refetchProfile } = useProfileQuery();
  const { data: categoriesData, isError: categoriesError, isFetching: categoriesFetching, refetch: refetchCategories } = useCategoriesQuery();

  if (!profileData) {
    return profileError && !profileFetching ? (
      <LoadErrorCard message={t.loadFailed} retryLabel={t.retry} onRetry={() => void refetchProfile()} />
    ) : (
      <LoadCard label={t.loaderOpening} />
    );
  }

  if (profileData.profile) {
    return (
      <div className="sheet ruled pad-margin space-y-4 py-8 pe-5">
        <h1 className="font-display text-2xl font-bold">{t.setupCompleteTitle}</h1>
        <p className="text-ink-2">{t.setupCompleteBody}</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard" className={cn(buttonVariants(), "h-11")}>
            {t.goDashboard}
          </Link>
          <Link href="/settings" className={cn(buttonVariants({ variant: "outline" }), "h-11")}>
            {t.settingsTitle}
          </Link>
        </div>
      </div>
    );
  }

  if (!categoriesData) {
    return categoriesError && !categoriesFetching ? (
      <LoadErrorCard message={t.loadFailed} retryLabel={t.retry} onRetry={() => void refetchCategories()} />
    ) : (
      <LoadCard label={t.loaderOpening} />
    );
  }

  return <SetupForm t={t} lang={lang} categories={categoriesData.categories} />;
}
