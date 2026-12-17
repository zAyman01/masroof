"use client";

import * as m from "motion/react-m";
import Link from "next/link";
import { useId, useState } from "react";
import { AuthShell, authInkButton } from "@/components/auth/AuthShell";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { FieldError } from "@/components/FieldError";
import { useReduced } from "@/components/motion/MotionRoot";
import { NotebookLoader } from "@/components/NotebookLoader";
import { PASSWORD_MAX_CHARS, PASSWORD_MIN_CHARS, passwordStrength } from "@masroof/domain/password-strength";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { apiFailureReason, useCompleteResetMutation, useSignOutMutation } from "@/store/api";
import type { Dict, Lang } from "@/lib/i18n";

/**
 * Sets a new password during an isolated recovery session.
 */
export function ResetPasswordForm({ t, lang }: { t: Dict; lang: Lang }) {
  const ids = useId();
  const reduced = useReduced();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [completeReset] = useCompleteResetMutation();
  const [signOut] = useSignOutMutation();

  function mapPasswordError(
    reason:
      | "password_too_short"
      | "password_too_long"
      | "password_mismatch"
      | "same_password"
      | "weak_password"
      | "password_breached",
  ): string {
    if (reason === "password_too_short") return t.passwordTooShort;
    if (reason === "password_too_long") return t.passwordTooLong;
    if (reason === "password_mismatch") return t.passwordMismatch;
    if (reason === "same_password") return t.passwordSameAsOld;
    if (reason === "password_breached") return t.passwordBreached;
    return t.passwordWeak;
  }

  async function submit() {
    if (busy) return;
    if (password.length < PASSWORD_MIN_CHARS) return setError(t.passwordTooShort);
    if (password.length > PASSWORD_MAX_CHARS) return setError(t.passwordTooLong);
    if (password !== confirmPassword) return setError(t.passwordMismatch);
    if (passwordStrength(password).level === "weak") return setError(t.passwordWeak);

    setBusy(true);
    setError(undefined);
    setExpired(false);

    try {
      const res = await completeReset({ password, confirmPassword }).unwrap();
      if (!res.ok) {
        setBusy(false);
        const reason = res.reason;
        if (reason === "session_expired") {
          setExpired(true);
          return setError(t.resetSessionExpired);
        }
        if (reason === "rate_limit") return setError(t.loginRateLimited);
        if (reason === "failed") return setError(t.resetError);
        return setError(mapPasswordError(reason as Parameters<typeof mapPasswordError>[0]));
      }
      window.location.assign(res.redirectTo ?? "/dashboard");
    } catch (e) {
      setBusy(false);
      const reason = apiFailureReason(e);
      if (reason === "session_expired") {
        setExpired(true);
        return setError(t.resetSessionExpired);
      }
      if (reason === "rate_limit") return setError(t.loginRateLimited);
      if (reason === "failed") return setError(t.resetError);
      return setError(mapPasswordError(reason as Parameters<typeof mapPasswordError>[0]));
    }
  }

  const errId = `${ids}-err`;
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
          <h1 className="font-display text-[clamp(2.25rem,5vw,3rem)] leading-[1.15] font-bold text-balance">{t.resetTitle}</h1>
          <p className="text-lg leading-relaxed text-ink-2 text-pretty">{t.resetSub}</p>
        </div>

        <div className="grid gap-4">
          <div className="grid gap-2">
            <label htmlFor={`${ids}-password`} className="text-sm font-bold text-ink">
              {t.newPasswordLabel}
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
              {t.confirmNewPasswordLabel}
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

          {expired && (
            <Link
              href="/forgot-password"
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-green px-4 text-sm font-bold text-green transition-colors hover:bg-green-soft"
            >
              {t.requestNewResetLink}
            </Link>
          )}
        </div>

        <button type="submit" disabled={busy} className={authInkButton}>
          {busy ? <NotebookLoader size="sm" label={t.updatingPassword} /> : t.updatePasswordButton}
        </button>

        <p className="text-center text-sm text-ink-2">
          <button
            type="button"
            onClick={() => {
              void signOut();
              window.location.assign("/login");
            }}
            className="font-bold text-ink-2 underline decoration-rule underline-offset-4 hover:text-ink"
          >
            {t.cancelAndSignOut}
          </button>
        </p>
      </m.form>
    </AuthShell>
  );
}
