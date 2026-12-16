"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { authInkButton } from "@/components/auth/AuthShell";
import { Logo } from "@/components/Logo";
import { NotebookLoader } from "@/components/NotebookLoader";
import { ThemeToggle } from "@/components/ThemeToggle";
import { dict, dirOf, type Lang } from "@/lib/i18n";
import { useConfirmLinkMutation } from "@/store/api";

type FailureReason = "invalid_link" | "expired_or_used" | "pkce_mismatch" | "rate_limit" | "failed";

/**
 * Scanner-safe email confirmation and password recovery landing screen.
 * Tokens are never consumed on GET; only an explicit user click invokes the Server Action.
 * Language switches in local React state so query tokens are never lost on navigation.
 */
export function ConfirmAuthForm({
  initialLang,
  tokenHash,
  type,
  code,
  flow,
  next,
  initialError,
}: {
  initialLang: Lang;
  tokenHash?: string;
  type?: string;
  code?: string;
  flow?: string;
  next?: string;
  initialError?: boolean;
}) {
  const [lang, setLang] = useState<Lang>(initialLang);
  const [busy, setBusy] = useState(false);
  const [confirmLink] = useConfirmLinkMutation();
  const isRecovery = type === "recovery" || flow === "recovery";
  const hasParams = Boolean((tokenHash && type) || code);
  const [failureReason, setFailureReason] = useState<FailureReason | null>(
    initialError ? "expired_or_used" : hasParams ? null : "invalid_link",
  );

  useEffect(() => {
    if (window.location.search) {
      window.history.replaceState(null, "", "/auth/confirm");
    }
  }, []);

  const t = dict(lang);
  const dir = dirOf(lang);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await confirmLink({ tokenHash, type, code, flow, next }).unwrap();
      if (!res.ok) {
        setBusy(false);
        setFailureReason(res.reason as FailureReason);
        return;
      }
      window.location.assign(res.redirectTo);
    } catch (e) {
      setBusy(false);
      const reason = (e as { data?: { reason?: string } })?.data?.reason;
      setFailureReason((reason as FailureReason | undefined) ?? "failed");
    }
  }

  function failureMessage(): string {
    if (failureReason === "rate_limit") return t.loginRateLimited;
    if (failureReason === "pkce_mismatch") return t.confirmPkceMismatchBody;
    if (failureReason === "invalid_link") return t.confirmInvalidBody;
    return isRecovery ? t.confirmExpiredRecoveryBody : t.confirmExpiredSignupBody;
  }

  return (
    <div dir={dir} lang={lang} className="flex min-h-full flex-1 flex-col paper-stock">
      <header className="border-b border-rule bg-paper/95 pt-[env(safe-area-inset-top)]">
        <div className="wrap flex h-16 items-center justify-between gap-3">
          <Link href="/" className="shrink-0 rounded-md">
            <Logo className="text-green" />
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === "ar" ? "en" : "ar"))}
              className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-ink-2 underline decoration-transparent decoration-2 underline-offset-[7px] hover:text-ink hover:decoration-margin"
            >
              {lang === "ar" ? "English" : "عربي"}
            </button>
            <ThemeToggle t={t} />
          </div>
        </div>
      </header>

      <main id="main" className="wrap flex flex-1 items-center justify-center py-12">
        <div className="w-full max-w-[28rem] rounded-md border border-rule bg-paper-2/80 p-6 shadow-[var(--shadow-2)] sm:p-8">
          {failureReason ? (
            <div className="grid gap-5">
              <div className="grid gap-2">
                <h1 className="font-display text-[clamp(1.75rem,4vw,2.25rem)] leading-[1.2] font-bold text-balance">
                  {t.confirmInvalidTitle}
                </h1>
                <p className="text-base leading-relaxed text-ink-2 text-pretty">{failureMessage()}</p>
              </div>
              <div className="grid gap-3">
                {isRecovery ? (
                  <Link href="/forgot-password" className={authInkButton}>
                    {t.requestNewResetLink}
                  </Link>
                ) : (
                  <Link href="/login" className={authInkButton}>
                    {t.goToSignIn}
                  </Link>
                )}
                {!isRecovery && (
                  <Link
                    href="/signup"
                    className="inline-flex min-h-11 items-center justify-center rounded-md border border-rule bg-paper px-4 text-sm font-bold text-ink transition-colors hover:border-green hover:text-green"
                  >
                    {t.goToSignUp}
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <div className="grid gap-6">
              <div className="grid gap-2">
                <h1 className="font-display text-[clamp(1.9rem,4vw,2.4rem)] leading-[1.2] font-bold text-balance">
                  {isRecovery ? t.confirmRecoveryTitle : t.confirmSignupTitle}
                </h1>
                <p className="text-base leading-relaxed text-ink-2 text-pretty">
                  {isRecovery ? t.confirmRecoverySub : t.confirmSignupSub}
                </p>
              </div>

              <button type="button" disabled={busy} onClick={() => void confirm()} className={authInkButton}>
                {busy ? (
                  <NotebookLoader size="sm" label={t.confirmingLink} />
                ) : isRecovery ? (
                  t.confirmRecoveryButton
                ) : (
                  t.confirmSignupButton
                )}
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
