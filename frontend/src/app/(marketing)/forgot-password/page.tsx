"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ForgotPasswordForm } from "@/components/ForgotPasswordForm";
import { useDict, useLang } from "@/lib/use-dict";

export default function ForgotPasswordPage() {
  // useSearchParams needs a Suspense boundary in a prerendered route.
  return (
    <Suspense fallback={null}>
      <ForgotPasswordInner />
    </Suspense>
  );
}

function ForgotPasswordInner() {
  const t = useDict();
  const lang = useLang();
  const searchParams = useSearchParams();
  return <ForgotPasswordForm t={t} lang={lang} expired={searchParams.get("expired") === "1"} />;
}
