"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ConfirmAuthForm } from "@/components/ConfirmAuthForm";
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
  return (
    <ConfirmAuthForm
      initialLang={lang}
      tokenHash={params.get("token_hash") ?? undefined}
      type={params.get("type") ?? undefined}
      code={params.get("code") ?? undefined}
      flow={params.get("flow") ?? undefined}
      next={params.get("next") ?? undefined}
      initialError={Boolean(params.get("error") || params.get("error_code"))}
    />
  );
}
