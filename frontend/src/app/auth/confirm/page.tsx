"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ConfirmAuthForm } from "@/components/ConfirmAuthForm";
import { clearStashedAuthLinkParams, readStashedAuthLinkParams } from "@/lib/auth-link-params";
import { useLang } from "@/lib/use-dict";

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
  // in sessionStorage. The live URL is empty by the time this renders, so the stash is the
  // source; the URL is the fallback when the stash could not be written.
  const [stashed, setStashed] = useState<URLSearchParams | null>(null);
  useEffect(() => {
    setStashed(readStashedAuthLinkParams());
    // The parameters now live in React state; the copy in sessionStorage is not needed again.
    clearStashedAuthLinkParams();
  }, []);

  const get = (name: string): string | undefined => {
    const fromUrl = params.get(name);
    if (fromUrl !== null) return fromUrl;
    return stashed?.get(name) ?? undefined;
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
