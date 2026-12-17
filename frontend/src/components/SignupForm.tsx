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
import { PASSWORD_MAX_CHARS, PASSWORD_MIN_CHARS, passwordStrength } from "@masroof/domain/password-strength";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { apiFailureReason, apiRetryAfter, useResendConfirmationMutation, useSignUpMutation } from "@/store/api";
import type { Dict, Lang } from "@/lib/i18n";
import { localDigits } from "@/lib/i18n";
import { safeNext } from "@/lib/safe-next";

/**
 * Self-service email + password sign-up form. Submits via Server Action so cookies stay httpOnly.
 */
export function SignupForm({
  t,
  lang,
  next,
}: {
  t: Dict;
  lang: Lang;
  next?: string;
}) {
  const ids = useId();
  const reduced = useReduced();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [resendNotice, setResendNotice] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const cooldown = useCooldown();
  const [signUp] = useSignUpMutation();
  const [resendConfirmation] = useResendConfirmationMutation();

  function mapPasswordError(
    reason:
      | "password_too_short"
      | "password_too_long"
      | "password_mismatch"
      | "weak_password"
      | "password_breached",
  ): string {
    if (reason === "password_too_short") return t.passwordTooShort;
    if (reason === "password_too_long") return t.passwordTooLong;
    if (reason === "password_mismatch") return t.passwordMismatch;
    if (reason === "password_breached") return t.passwordBreached;
    return t.passwordWeak;
  }

  async function submit() {
    if (busy) return;
    const trimmed = email.trim();
    if (!trimmed) return setError(t.loginInvalidEmail);

    if (password.length < PASSWORD_MIN_CHARS) return setError(t.passwordTooShort);
    if (password.length > PASSWORD_MAX_CHARS) return setError(t.passwordTooLong);
    if (password !== confirmPassword) return setError(t.passwordMismatch);
    if (passwordStrength(password).level === "weak") return setError(t.passwordWeak);

    setBusy(true);
    setError(undefined);

    try {
      const res = await signUp({ email: trimmed, password, confirmPassword, next, lang }).unwrap();
      if (res.ok && res.confirmed) {
        const target = next ? safeNext(next) : "/setup";
        window.location.assign(target);
        return;
      }
    } catch (e) {
      setBusy(false);
      const reason = apiFailureReason(e);
      if (reason === "invalid_email") return setError(t.loginInvalidEmail);
      if (reason === "rate_limit") {
        cooldown.start(apiRetryAfter(e) ?? 60);
        return setError(t.loginRateLimited);
      }
      if (reason === "failed") return setError(t.signupError);
      return setError(mapPasswordError(reason as Parameters<typeof mapPasswordError>[0]));
    }

    setBusy(false);
    setSubmittedEmail(trimmed);
    cooldown.start(60);
  }

  async function resend() {
    if (!submittedEmail || resending || cooldown.active) return;
    setResending(true);
    setError(undefined);
    setResendNotice(undefined);
    try {
      await resendConfirmation({ email: submittedEmail, next, lang }).unwrap();
    } catch (e) {
      setResending(false);
      const reason = apiFailureReason(e);
      if (reason === "rate_limit") {
        cooldown.start(apiRetryAfter(e) ?? 60);
        return setError(t.loginRateLimited);
      }
      return setError(t.signupError);
    }
    setResending(false);
    cooldown.start(60);
    setResendNotice(t.resendSentNotice);
  }

  const errId = `${ids}-err`;
  const loginHref = next ? `/login?next=${encodeURIComponent(safeNext(next))}` : "/login";
  const enter = reduced
    ? { initial: false as const }
    : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] as const } };

  if (submittedEmail) {
    return (
      <AuthShell t={t} lang={lang}>
        <m.div {...enter} className="grid gap-5 rounded-md border border-rule bg-paper-2/75 p-6">
          <div className="grid gap-2">
            <h1 className="font-display text-[clamp(1.9rem,4vw,2.5rem)] leading-[1.2] font-bold text-balance">{t.signupCheckEmailTitle}</h1>
            <p className="text-base leading-relaxed text-ink-2 text-pretty">
              {t.signupCheckEmailBody.replace("{email}", submittedEmail)}
            </p>
            <p className="text-sm leading-relaxed text-ink-2">{t.signupCheckEmailExistingHint}</p>
          </div>

          <FieldError id={errId} text={error} />
          {resendNotice && (
            <p role="status" className="text-sm font-medium text-green">
              {resendNotice}
            </p>
          )}

          <div className="grid gap-3">
            <button
              type="button"
              disabled={resending || cooldown.active}
              onClick={() => void resend()}
              className={authInkButton}
            >
              {resending ? (
                <NotebookLoader size="sm" label={t.resending} />
              ) : cooldown.active ? (
                t.resendCooldown.replace("{s}", localDigits(cooldown.secondsLeft, lang))
              ) : (
                t.resendConfirmationButton
              )}
            </button>

            <Link
              href={loginHref}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-rule bg-paper px-4 text-sm font-bold text-ink transition-colors hover:border-green hover:text-green"
            >
              {t.alreadyConfirmedSignIn}
            </Link>
          </div>
        </m.div>
      </AuthShell>
    );
  }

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
          <h1 className="font-display text-[clamp(2.25rem,5vw,3rem)] leading-[1.15] font-bold text-balance">{t.signupTitle}</h1>
          <p className="text-lg leading-relaxed text-ink-2 text-pretty">{t.signupSub}</p>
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
            <label htmlFor={`${ids}-password`} className="text-sm font-bold text-ink">
              {t.passwordLabel}
            </label>
            <PasswordInput
              id={`${ids}-password`}
              value={password}
              onChange={setPassword}
              placeholder={t.placeholderPassword}
              autoComplete="new-password"
              ariaInvalid={!!error}
              ariaDescribedBy={error ? `${errId} ${ids}-pw-hint` : `${ids}-pw-hint`}
              showLabel={t.showPassword}
              hideLabel={t.hidePassword}
            />
            <p id={`${ids}-pw-hint`} className="text-xs text-ink-2">
              {t.passwordHint}
            </p>
            <PasswordStrengthMeter password={password} t={t} />
          </div>

          <div className="grid gap-2">
            <label htmlFor={`${ids}-confirm`} className="text-sm font-bold text-ink">
              {t.confirmPasswordLabel}
            </label>
            <PasswordInput
              id={`${ids}-confirm`}
              value={confirmPassword}
              onChange={setConfirmPassword}
              placeholder={t.placeholderConfirmPassword}
              autoComplete="new-password"
              ariaInvalid={!!error}
              ariaDescribedBy={error ? errId : undefined}
              showLabel={t.showPassword}
              hideLabel={t.hidePassword}
            />
          </div>

          <FieldError id={errId} text={error} />
        </div>

        <button type="submit" disabled={busy} className={authInkButton}>
          {busy ? <NotebookLoader size="sm" label={t.signingUp} /> : t.signUpButton}
        </button>

        <p className="text-center text-sm text-ink-2">
          {t.haveAccountPrompt}{" "}
          <Link href={loginHref} className="font-bold text-green underline decoration-green/40 underline-offset-4 hover:decoration-green">
            {t.signInButton}
          </Link>
        </p>
      </m.form>
    </AuthShell>
  );
}
