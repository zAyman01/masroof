"use client";

import * as m from "motion/react-m";
import { useId, useState } from "react";
import { FieldError } from "@/components/FieldError";
import { useReduced } from "@/components/motion/MotionRoot";
import { NotebookLoader } from "@/components/NotebookLoader";
import { Button } from "@/components/ui/button";
import type { Dict, Lang } from "@/lib/i18n";
import { localDigits } from "@/lib/i18n";
import { signInWithPassword } from "@/lib/auth-actions";
import { safeNext } from "@/lib/safe-next";

const DEMO_EMAIL = "demo@masroof.app";
const DEMO_PASSWORD = "123456789";

const inkButton =
  "inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-green px-6 text-base font-bold text-paper shadow-[0_3px_0_color-mix(in_srgb,var(--green)_55%,#000)] transition-[translate,background-color] duration-200 hover:-translate-y-0.5 active:translate-y-px disabled:pointer-events-none disabled:opacity-70 motion-reduce:transition-none";

const inputClass =
  "h-14 w-full rounded-md border-[1.5px] border-input bg-paper px-4 text-start rtl:text-right text-lg text-ink shadow-[inset_0_1px_0_rgb(0_0_0/0.04)] outline-none transition-[border-color] placeholder:text-pencil focus-visible:border-green focus-visible:ring-4 focus-visible:ring-green/20 aria-invalid:border-margin";

/**
 * Email + password sign-in form. Submits to a Server Action so session cookies stay httpOnly.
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
  const [error, setError] = useState<string | undefined>(linkFailed ? t.linkFailed : undefined);

  async function authenticate(targetEmail: string, targetPassword: string) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    const res = await signInWithPassword(targetEmail, targetPassword);
    if (!res.ok) {
      setBusy(false);
      const messages = {
        invalid_email: t.loginInvalidEmail,
        invalid_password: t.loginInvalidPassword,
        invalid_credentials: t.loginInvalidCredentials,
        rate_limit: t.loginRateLimited,
        failed: t.loginError,
      } as const;
      return setError(messages[res.reason]);
    }

    const target = next ? safeNext(next) : "/dashboard";
    window.location.assign(target);
  }

  async function submit() {
    if (busy) return;
    if (!email.trim()) return setError(t.loginInvalidEmail);
    if (!password) return setError(t.loginInvalidPassword);
    await authenticate(email, password);
  }

  async function signInAsDemo() {
    if (busy) return;
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASSWORD);
    await authenticate(DEMO_EMAIL, DEMO_PASSWORD);
  }

  const errId = `${ids}-err`;
  const enter = reduced
    ? { initial: false as const }
    : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] as const } };

  return (
    <section className="wrap grid min-h-[calc(100svh-4rem)] items-center gap-10 py-10 sm:py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:gap-16">
      <div className="mx-auto w-full max-w-[28rem] lg:mx-0">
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
                className={inputClass}
              />
            </div>

            <div className="grid gap-2">
              <label htmlFor={`${ids}-password`} className="text-sm font-bold text-ink">
                {t.passwordLabel}
              </label>
              <input
                id={`${ids}-password`}
                type="password"
                dir="ltr"
                autoComplete="current-password"
                placeholder={t.placeholderPassword}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!error}
                aria-describedby={error ? errId : undefined}
                className={inputClass}
              />
            </div>

            <FieldError id={errId} text={error} />
          </div>

          <button type="submit" disabled={busy} className={inkButton}>
            {busy ? <NotebookLoader size="sm" label={t.signingIn} /> : t.signInButton}
          </button>
        </m.form>

        <aside className="mt-5 space-y-3 rounded-md border border-dashed border-rule bg-paper-2/75 p-4">
          <div className="space-y-1">
            <p className="kicker">{t.loginDemoBadge}</p>
            <p className="text-sm leading-relaxed text-ink-2">{t.loginDemoDesc}</p>
          </div>

          <div dir="ltr" className="grid gap-1.5 rounded-sm border border-rule bg-paper px-3 py-2 font-mono text-xs text-ink">
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink-2">Email</span>
              <span className="font-semibold select-all">{DEMO_EMAIL}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink-2">Password</span>
              <span className="font-semibold select-all">{DEMO_PASSWORD}</span>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void signInAsDemo()}
            className="h-11 w-full border-green/40 bg-paper font-bold text-green hover:bg-green-soft hover:text-green"
          >
            {t.loginDemoButton}
          </Button>
        </aside>
      </div>

      <TodayPage t={t} lang={lang} />
    </section>
  );
}

/** Decorative: a handwritten page of the notebook the user is about to open (sample numbers, labelled). */
function TodayPage({ t, lang }: { t: Dict; lang: Lang }) {
  const rows = [
    [t.loginAsideLine1, 35],
    [t.loginAsideLine2, 20],
    [t.loginAsideLine3, 50],
  ] as const;
  return (
    <div aria-hidden className="relative mx-auto hidden w-full max-w-[26rem] lg:block">
      <div className="absolute inset-0 translate-x-3 translate-y-3 rotate-[2.5deg] rounded-md bg-cover shadow-[var(--shadow-2)] rtl:-translate-x-3 rtl:-rotate-[2.5deg]" />
      <div className="page-settle relative -rotate-[1.5deg] overflow-hidden rounded-[3px] border border-rule bg-paper shadow-[0_18px_40px_-18px_rgb(0_0_0/0.45)] [--line:2.75rem] rtl:rotate-[1.5deg]">
        <span className="block h-6 border-b border-rule bg-[radial-gradient(circle,color-mix(in_srgb,var(--kraft)_80%,#000)_4px,transparent_5px)] bg-[length:30px_24px] bg-repeat-x" />
        <div className="ruled-lines grid ps-[calc(var(--margin-x)+1.25rem)] pe-7 pt-[var(--line)] pb-[calc(var(--line)*0.5)]">
          <p className="font-hand text-sm leading-[var(--line)] text-margin">{t.loginAside}</p>
          {rows.map(([label, amount]) => (
            <p key={label} className="flex items-baseline justify-between gap-4 font-hand text-xl leading-[var(--line)] text-blue">
              <span className="truncate">{label}</span>
              <span className="num shrink-0">{localDigits(amount, lang)}</span>
            </p>
          ))}
          <div className="mt-[calc(var(--line)*0.5)] flex items-baseline justify-between border-t-2 border-double border-ink-2/50 pt-2 leading-[var(--line)]">
            <span className="text-sm font-bold text-ink-2">{t.loginExample}</span>
            <span className="font-display text-4xl font-bold text-green num">{localDigits(240, lang)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
