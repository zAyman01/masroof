"use client";

import Link from "next/link";
import { LangToggle } from "@/components/LangToggle";
import { Logo } from "@/components/Logo";
import { ResetPasswordForm } from "@/components/ResetPasswordForm";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useDict, useLang } from "@/lib/use-dict";
import { useSignOutMutation } from "@/store/api";

export default function ResetPasswordPage() {
  const t = useDict();
  const lang = useLang();
  const toggleTo = lang === "ar" ? "en" : "ar";
  const toggleLabel = lang === "ar" ? "English" : "العربية";
  const [signOut] = useSignOutMutation();

  return (
    <div className="flex min-h-full flex-1 flex-col paper-stock">
      <header className="border-b border-rule bg-paper/95 pt-[env(safe-area-inset-top)]">
        <div className="wrap flex h-16 items-center justify-between gap-3">
          <Link href="/reset-password" className="shrink-0 rounded-md">
            <Logo className="text-green" />
          </Link>
          <div className="flex items-center gap-2 sm:gap-3">
            <LangToggle
              to={toggleTo}
              className="inline-flex min-h-11 items-center px-2 text-xs sm:text-sm font-medium text-ink-2 underline decoration-transparent decoration-2 underline-offset-[7px] hover:text-ink hover:decoration-margin"
            >
              {toggleLabel}
            </LangToggle>
            <ThemeToggle t={t} />
            <button
              type="button"
              onClick={() => {
                void signOut();
                window.location.assign("/login");
              }}
              className="inline-flex min-h-11 items-center rounded-full border border-rule px-3 text-xs font-bold text-ink-2 transition-colors hover:border-ink hover:text-ink sm:px-4 sm:text-sm"
            >
              {t.signOut}
            </button>
          </div>
        </div>
      </header>
      <main id="main" className="flex-1 overflow-x-clip">
        <ResetPasswordForm t={t} lang={lang} />
      </main>
    </div>
  );
}
