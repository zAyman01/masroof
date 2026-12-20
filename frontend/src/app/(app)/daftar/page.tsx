"use client";

import { DaftarView } from "@/components/daftar/DaftarView";
import { todayCairo } from "@/lib/today";
import { useRequireProfile } from "@/lib/use-profile";

export default function DaftarPage() {
  const profile = useRequireProfile();
  if (!profile) return null;
  return <DaftarView today={todayCairo()} />;
}
