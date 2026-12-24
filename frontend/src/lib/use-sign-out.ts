"use client";

import { toast } from "sonner";
import { useSignOutMutation } from "@/store/api";
import { clearAllChats } from "@/lib/chat-history";
import { useDict } from "@/lib/use-dict";

/**
 * Signs out and returns to the sign-in page. The session cookie lives on the API origin, so the
 * API has to revoke it before the browser leaves.
 *
 * The stored chat history goes with it: a thread holds the user's own financial conversation,
 * and on a shared device it must not outlive the session.
 */
export function useSignOut(): () => void {
  const [signOut] = useSignOutMutation();
  const t = useDict();
  return async () => {
    const { data: signedOut } = await signOut();
    if (!signedOut?.ok) {
      toast.error(t.errNetwork);
      return;
    }
    clearAllChats();
    window.location.replace("/login");
  };
}
