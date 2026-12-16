"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { SignupForm } from "@/components/SignupForm";
import { useDict, useLang } from "@/lib/use-dict";

export default function SignupPage() {
  // useSearchParams needs a Suspense boundary in a prerendered route.
  return (
    <Suspense fallback={null}>
      <SignupInner />
    </Suspense>
  );
}

function SignupInner() {
  const t = useDict();
  const lang = useLang();
  const searchParams = useSearchParams();
  return <SignupForm t={t} lang={lang} next={searchParams.get("next") ?? undefined} />;
}
