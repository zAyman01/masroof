"use client";

import * as m from "motion/react-m";
import Link from "next/link";
import { useId, useState } from "react";
import { AuthShell, authInkButton, authInputClass } from "@/components/auth/AuthShell";
import { useCooldown } from "@/components/auth/use-cooldown";
import { FieldError } from "@/components/FieldError";
import { useReduced } from "@/components/motion/MotionRoot";
import { NotebookLoader } from "@/components/NotebookLoader";
import { apiFailureReason, apiRetryAfter, useRequestRecoveryMutation } from "@/store/api";
import type { Dict, Lang } from "@/lib/i18n";
import { localDigits } from "@/lib/i18n";

/**
 * Password recovery request form with anti-enumeration and 60s resend cooldown.
 */
export function ForgotPasswordForm({
  t,
  lang,
  expired = false,
}: {
  t: Dict;
  lang: Lang;
  expired?: boolean;
}) {
  const ids = useId();
  const reduced = useReduced();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>(expired ? t.forgotExpiredNotice : undefined);
  const cooldown = useCooldown();
  const [requestRecovery] = useRequestRecoveryMutation();

  async function submit() {
    if (busy || cooldown.active) return;
    const trimmed = email.trim();
    if (!trimmed) return setError(t.loginInvalidEmail);

    setBusy(true);
    setError(undefined);
    try {
      await requestRecovery({ email: trimmed, lang }).unwrap();
    } catch (e) {
      setBusy(false);
      const reason = apiFailureReason(e);
      if (reason === "invalid_email") return setError(t.loginInvalidEmail);
      if (reason === "rate_limit") {
        cooldown.start(apiRetryAfter(e) ?? 60);
        return setError(t.loginRateLimited);
      }
      return setError(t.forgotError);
    }
    setBusy(false);
    setSentEmail(trimmed);
    cooldown.start(60);
  }

  async function resend() {
    if (!sentEmail || busy || cooldown.active) return;
    setBusy(true);
    setError(undefined);
    try {
      await requestRecovery({ email: sentEmail, lang }).unwrap();
    } catch (e) {
      setBusy(false);
      const reason = apiFailureReason(e);
      if (reason === "rate_limit") {
        cooldown.start(apiRetryAfter(e) ?? 60);
        return setError(t.loginRateLimited);
      }
      return setError(t.forgotError);
    }
    setBusy(false);
    cooldown.start(60);
  }

  const errId = `${ids}-err`;
  const enter = reduced
    ? { initial: false as const }
    : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] as const } };

  if (sentEmail) {
    return (
      <AuthShell t={t} lang={lang}>
        <m.div {...enter} className="grid gap-5 rounded-md border border-rule bg-paper-2/75 p-6">
          <div className="grid gap-2">
            <h1 className="font-display text-[clamp(1.9rem,4vw,2.5rem)] leading-[1.2] font-bold text-balance">{t.forgotCheckEmailTitle}</h1>
            <p className="text-base leading-relaxed text-ink-2 text-pretty">
              {t.forgotCheckEmailBody.replace("{email}", sentEmail)}
            </p>
          </div>

          <FieldError id={errId} text={error} />

          <div className="grid gap-3">
            <button
              type="button"
              disabled={busy || cooldown.active}
              onClick={() => void resend()}
              className={authInkButton}
            >
              {busy ? (
                <NotebookLoader size="sm" label={t.sendingResetLink} />
              ) : cooldown.active ? (
                t.resendCooldown.replace("{s}", localDigits(cooldown.secondsLeft, lang))
              ) : (
                t.sendResetLinkButton
              )}
            </button>
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-rule bg-paper px-4 text-sm font-bold text-ink transition-colors hover:border-green hover:text-green"
            >
              {t.backToSignIn}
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
          <h1 className="font-display text-[clamp(2.25rem,5vw,3rem)] leading-[1.15] font-bold text-balance">{t.forgotTitle}</h1>
          <p className="text-lg leading-relaxed text-ink-2 text-pretty">{t.forgotSub}</p>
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

          <FieldError id={errId} text={error} />
        </div>

        <button type="submit" disabled={busy} className={authInkButton}>
          {busy ? <NotebookLoader size="sm" label={t.sendingResetLink} /> : t.sendResetLinkButton}
        </button>

        <p className="text-center text-sm text-ink-2">
          <Link href="/login" className="font-bold text-green underline decoration-green/40 underline-offset-4 hover:decoration-green">
            {t.backToSignIn}
          </Link>
        </p>
      </m.form>
    </AuthShell>
  );
}
