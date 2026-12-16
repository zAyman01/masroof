"use client";

import { useSignOutMutation } from "@/store/api";

/**
 * Signs out and returns to the sign-in page. The session cookie lives on the API origin, so the
 * API has to revoke it before the browser leaves.
 */
export function useSignOut(): () => void {
  const [signOut] = useSignOutMutation();
  return () => {
    void signOut();
    if (typeof window !== "undefined") window.location.assign("/login");
  };
}
