"use client";

import { useId, useState } from "react";
import { PASSWORD_MAX_CHARS, PASSWORD_MIN_CHARS, passwordStrength } from "@masroof/domain/password-strength";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { FieldError } from "@/components/FieldError";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { apiFailureReason, useChangePasswordMutation } from "@/store/api";
import type { Dict } from "@/lib/i18n";

/**
 * Password change for the signed-in account.
 *
 * The API requires the current password, so a stolen session cookie alone cannot take the
 * account over, and it revokes every other session once the new password is saved.
 */
export function ChangePasswordForm({ t }: { t: Dict }) {
  const ids = useId();
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [changed, setChanged] = useState(false);
  const [changePassword] = useChangePasswordMutation();

  function mapReason(reason: string): string {
    if (reason === "invalid_credentials") return t.passwordCurrentWrong;
    if (reason === "rate_limit") return t.loginRateLimited;
    if (reason === "password_breached") return t.passwordBreached;
    if (reason === "same_password") return t.passwordSameAsOld;
    if (reason === "password_too_short") return t.passwordTooShort;
    if (reason === "password_too_long") return t.passwordTooLong;
    if (reason === "password_mismatch") return t.passwordMismatch;
    if (reason === "weak_password") return t.passwordWeak;
    return t.changePasswordError;
  }

  async function submit() {
    if (busy) return;
    setChanged(false);

    if (!currentPassword) return setError(t.passwordCurrentRequired);
    if (password.length < PASSWORD_MIN_CHARS) return setError(t.passwordTooShort);
    if (password.length > PASSWORD_MAX_CHARS) return setError(t.passwordTooLong);
    if (password !== confirmPassword) return setError(t.passwordMismatch);
    if (passwordStrength(password).level === "weak") return setError(t.passwordWeak);
    if (password === currentPassword) return setError(t.passwordSameAsOld);

    setBusy(true);
    setError(undefined);
    try {
      const res = await changePassword({ currentPassword, password, confirmPassword }).unwrap();
      if (!res.ok) {
        setError(mapReason(res.reason ?? "failed"));
        return;
      }
      setCurrentPassword("");
      setPassword("");
      setConfirmPassword("");
      setChanged(true);
    } catch (e) {
      setError(mapReason(apiFailureReason(e)));
    } finally {
      setBusy(false);
    }
  }

  const errId = `${ids}-err`;

  return (
    <section className="space-y-4 border-t border-dashed border-rule pt-6" aria-labelledby={`${ids}-title`}>
      <div className="space-y-1">
        <h2 id={`${ids}-title`} className="font-display text-2xl font-bold">
          {t.changePasswordTitle}
        </h2>
        <p className="text-sm text-ink-2">{t.changePasswordSub}</p>
      </div>

      <div className="grid max-w-md gap-4">
        <div className="grid gap-2">
          <Label htmlFor={`${ids}-current`}>{t.currentPasswordLabel}</Label>
          <PasswordInput
            id={`${ids}-current`}
            value={currentPassword}
            onChange={setCurrentPassword}
            placeholder={t.placeholderCurrentPassword}
            autoComplete="current-password"
            ariaInvalid={!!error}
            ariaDescribedBy={error ? errId : undefined}
            showLabel={t.showPassword}
            hideLabel={t.hidePassword}
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor={`${ids}-new`}>{t.newPasswordLabel}</Label>
          <PasswordInput
            id={`${ids}-new`}
            value={password}
            onChange={setPassword}
            placeholder={t.placeholderPassword}
            autoComplete="new-password"
            ariaInvalid={!!error}
            ariaDescribedBy={error ? `${errId} ${ids}-hint` : `${ids}-hint`}
            showLabel={t.showPassword}
            hideLabel={t.hidePassword}
          />
          <p id={`${ids}-hint`} className="text-xs text-ink-2">
            {t.passwordHint}
          </p>
          <PasswordStrengthMeter password={password} t={t} />
        </div>

        <div className="grid gap-2">
          <Label htmlFor={`${ids}-confirm`}>{t.confirmNewPasswordLabel}</Label>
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
        {changed && (
          <p role="status" className="text-sm font-medium text-green">
            {t.passwordChanged}
          </p>
        )}

        <Button type="button" className="h-11 justify-self-start px-6" disabled={busy} onClick={() => void submit()}>
          {busy ? t.changingPassword : t.changePasswordButton}
        </Button>
      </div>
    </section>
  );
}
