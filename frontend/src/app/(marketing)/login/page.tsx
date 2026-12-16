"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { useDict, useLang } from "@/lib/use-dict";

export default function LoginPage() {
  // useSearchParams needs a Suspense boundary in a prerendered route.
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  );
}

function LoginInner() {
  const t = useDict();
  const lang = useLang();
  const searchParams = useSearchParams();
  return (
    <LoginForm
      t={t}
      lang={lang}
      linkFailed={searchParams.get("link") === "failed"}
      next={searchParams.get("next") ?? undefined}
    />
  );
}
