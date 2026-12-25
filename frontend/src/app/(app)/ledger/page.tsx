"use client";

import { LedgerHeader } from "@/components/LedgerPeriods";
import { useDict } from "@/lib/use-dict";
import { useRequireProfile } from "@/lib/use-profile";
import { LedgerResults } from "./LedgerResults";

export default function LedgerPage() {
  const profile = useRequireProfile();
  const t = useDict();
  if (!profile) return null;

  return (
    <div className="space-y-8">
      <LedgerHeader title={t.recordsTitle} subtitle={t.recordsIntro} t={t} />
      <LedgerResults userId={profile.id} title={t.recordsTitle} searchPlaceholder={t.ledgerSearchAll} />
    </div>
  );
}
