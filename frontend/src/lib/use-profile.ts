"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useProfileQuery, type ProfileDto } from "@/store/api";

/** The signed-in user, or null while the query is still loading. */
export function useProfile(): ProfileDto | null {
  const { data } = useProfileQuery();
  return data?.profile ?? null;
}

/**
 * The signed-in user for pages that need one. A user who is signed in but has no profile is sent
 * to the setup page, the same as the server used to do.
 */
export function useRequireProfile(): ProfileDto | null {
  const { data } = useProfileQuery();
  const router = useRouter();
  const profile = data?.profile ?? null;
  useEffect(() => {
    if (data && !data.profile) router.replace("/setup");
  }, [data, router]);
  return profile;
}
