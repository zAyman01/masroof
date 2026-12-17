"use client";

import { useSignOutMutation } from "@/store/api";
import { clearAllChats } from "@/lib/chat-history";

/**
 * Signs out and returns to the sign-in page. The session cookie lives on the API origin, so the
 * API has to revoke it before the browser leaves.
 *
 * The stored chat history goes with it: a thread holds the user's own financial conversation,
 * and on a shared device it must not outlive the session.
 */
export function useSignOut(): () => void {
  const [signOut] = useSignOutMutation();
  return () => {
    void signOut();
    clearAllChats();
    if (typeof window !== "undefined") window.location.assign("/login");
  };
}
