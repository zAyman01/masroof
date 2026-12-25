"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { NotebookLoader } from "@/components/NotebookLoader";
import { useDict, useLang } from "@/lib/use-dict";
import { useProfileQuery } from "@/store/api";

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
  const router = useRouter();
  const { data: account, isFetching, isSuccess } = useProfileQuery(undefined, { refetchOnMountOrArgChange: true });
  const signedIn = isSuccess && !isFetching;

  useEffect(() => {
    if (signedIn) router.replace(account?.profile ? "/dashboard" : "/setup");
  }, [signedIn, account, router]);

  if (isFetching || signedIn) return <NotebookLoader label={t.signingIn} />;

  return (
    <LoginForm
      t={t}
      lang={lang}
      linkFailed={searchParams.get("link") === "failed"}
      next={searchParams.get("next") ?? undefined}
    />
  );
}
