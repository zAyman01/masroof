"use client";

import * as m from "motion/react-m";
import Link from "next/link";
import { useId, useState } from "react";
import { AuthShell, authInkButton, authInputClass } from "@/components/auth/AuthShell";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { useCooldown } from "@/components/auth/use-cooldown";
import { FieldError } from "@/components/FieldError";
import { useReduced } from "@/components/motion/MotionRoot";
import { NotebookLoader } from "@/components/NotebookLoader";
import { apiFailureReason, apiRetryAfter, useResendConfirmationMutation, useSignInMutation } from "@/store/api";
import type { Dict, Lang } from "@/lib/i18n";
import { localDigits } from "@/lib/i18n";
import { safeNext } from "@/lib/safe-next";

/**
 * Email + password sign-in form. The session cookie is set by the API, so it stays httpOnly.
 */
export function LoginForm({
  t,
  lang,
  linkFailed = false,
  next,
}: {
  t: Dict;
  lang: Lang;
  linkFailed?: boolean;
  next?: string;
}) {
  const ids = useId();
  const reduced = useReduced();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(linkFailed ? t.linkFailed : undefined);
  const cooldown = useCooldown();
  const [signIn] = useSignInMutation();
  const [resendConfirmation] = useResendConfirmationMutation();

  async function submit() {
    if (busy) return;
    if (!email.trim()) return setError(t.loginInvalidEmail);
    if (!password) return setError(t.loginInvalidPassword);

    setBusy(true);
    setError(undefined);
    setUnconfirmed(false);
    setResendNotice(undefined);

    try {
      await signIn({ email, password }).unwrap();
    } catch (e) {
      setBusy(false);
      const reason = apiFailureReason(e);
      if (reason === "email_not_confirmed") {
        setUnconfirmed(true);
        return setError(t.loginEmailNotConfirmed);
      }
      const messages = {
        invalid_email: t.loginInvalidEmail,
        invalid_password: t.loginInvalidPassword,
        invalid_credentials: t.loginInvalidCredentials,
        rate_limit: t.loginRateLimited,
        failed: t.loginError,
      } as const;
      return setError(messages[reason as keyof typeof messages] ?? t.loginError);
    }

    const target = next ? safeNext(next) : "/dashboard";
    window.location.assign(target);
  }

  async function resend() {
    if (resending || cooldown.active) return;
    setResending(true);
    setResendNotice(undefined);
    try {
      await resendConfirmation({ email, next, lang }).unwrap();
    } catch (e) {
      setResending(false);
      const reason = apiFailureReason(e);
      if (reason === "rate_limit") {
        cooldown.start(apiRetryAfter(e) ?? 60);
        return setError(t.loginRateLimited);
      }
      return setError(reason === "invalid_email" ? t.loginInvalidEmail : t.loginError);
    }
    cooldown.start(60);
    setError(undefined);
    setResendNotice(t.resendSentNotice);
  }

  const errId = `${ids}-err`;
  const signupHref = next ? `/signup?next=${encodeURIComponent(safeNext(next))}` : "/signup";
  const enter = reduced
    ? { initial: false as const }
    : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] as const } };

  return (
    <AuthShell t={t} lang={lang}>
      <m.form
        {...enter}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        noValidate
        className="grid gap-6"
      >
        <div className="grid gap-3">
          <h1 className="font-display text-[clamp(2.25rem,5vw,3rem)] leading-[1.15] font-bold text-balance">{t.loginTitle}</h1>
          <p className="text-lg leading-relaxed text-ink-2 text-pretty">{t.loginSub}</p>
        </div>

        <div className="grid gap-4">
          <div className="grid gap-2">
            <label htmlFor={`${ids}-email`} className="text-sm font-bold text-ink">
              {t.emailLabel}
            </label>
            <input
              id={`${ids}-email`}
              type="email"
              dir="ltr"
              autoComplete="email"
              autoFocus
              inputMode="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={!!error}
              aria-describedby={error ? errId : undefined}
              className={authInputClass}
            />
          </div>

          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={`${ids}-password`} className="text-sm font-bold text-ink">
                {t.passwordLabel}
              </label>
              <Link
                href="/forgot-password"
                className="text-xs font-bold text-green underline decoration-green/40 underline-offset-4 hover:decoration-green"
              >
                {t.forgotPasswordLink}
              </Link>
            </div>
            <PasswordInput
              id={`${ids}-password`}
              value={password}
              onChange={setPassword}
              placeholder={t.placeholderPassword}
              autoComplete="current-password"
              ariaInvalid={!!error}
              ariaDescribedBy={error ? errId : undefined}
              showLabel={t.showPassword}
              hideLabel={t.hidePassword}
            />
          </div>

          <FieldError id={errId} text={error} />

          {unconfirmed && (
            <div className="grid gap-3 rounded-md border border-dashed border-rule bg-paper-2/75 p-3.5">
              <button
                type="button"
                disabled={resending || cooldown.active}
                onClick={() => void resend()}
                className="inline-flex min-h-10 items-center justify-center rounded-md border border-green/50 bg-paper px-4 text-sm font-bold text-green transition-colors hover:bg-green-soft disabled:pointer-events-none disabled:opacity-60"
              >
                {resending
                  ? t.resending
                  : cooldown.active
                    ? t.resendCooldown.replace("{s}", localDigits(cooldown.secondsLeft, lang))
                    : t.resendConfirmationButton}
              </button>
              {resendNotice && (
                <p role="status" className="text-sm text-green">
                  {resendNotice}
                </p>
              )}
            </div>
          )}
        </div>

        <button type="submit" disabled={busy} className={authInkButton}>
          {busy ? <NotebookLoader size="sm" label={t.signingIn} /> : t.signInButton}
        </button>

        <p className="text-center text-sm text-ink-2">
          {t.noAccountPrompt}{" "}
          <Link href={signupHref} className="font-bold text-green underline decoration-green/40 underline-offset-4 hover:decoration-green">
            {t.createAccountLink}
          </Link>
        </p>
      </m.form>
    </AuthShell>
  );
}
