"use client";

import { Suspense, useMemo, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { ConfirmAuthForm } from "@/components/ConfirmAuthForm";
import { AUTH_LINK_STORAGE_KEY } from "@/lib/auth-link-params";
import { useLang } from "@/lib/use-dict";

/**
 * The stash is written once, before hydration, by the head script. Nothing changes it afterwards,
 * so there is nothing to subscribe to.
 */
function subscribeToStash(): () => void {
  return () => undefined;
}

function readStash(): string {
  try {
    return window.sessionStorage.getItem(AUTH_LINK_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export default function ConfirmAuthPage() {
  // useSearchParams needs a Suspense boundary in a prerendered route.
  return (
    <Suspense fallback={null}>
      <ConfirmInner />
    </Suspense>
  );
}

function ConfirmInner() {
  const lang = useLang();
  const params = useSearchParams();
  // The head script takes the token out of the address bar before the first paint and leaves it
  // in sessionStorage, so the live URL is empty by the time this renders. The stash is the
  // source; the URL is the fallback for a browser where the stash could not be written.
  //
  // useSyncExternalStore rather than state in an effect: the server rendered the page without
  // the stashed parameters, and the browser has to reconcile with that markup rather than
  // replace it.
  const stashed = useSyncExternalStore(subscribeToStash, readStash, () => "");
  const stashedParams = useMemo(() => new URLSearchParams(stashed), [stashed]);

  const get = (name: string): string | undefined => {
    const fromUrl = params.get(name);
    if (fromUrl !== null) return fromUrl;
    return stashedParams.get(name) ?? undefined;
  };

  return (
    <ConfirmAuthForm
      initialLang={lang}
      tokenHash={get("token_hash")}
      type={get("type")}
      code={get("code")}
      flow={get("flow")}
      next={get("next")}
      initialError={Boolean(get("error") || get("error_code"))}
    />
  );
}
