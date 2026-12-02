"use client";

import * as m from "motion/react-m";
import { useEffect, useId, useState } from "react";
import { ArrowLeftIcon, KeyRoundIcon, MailCheckIcon, RotateCcwIcon, ShieldCheckIcon } from "lucide-react";
import { FieldError } from "@/components/FieldError";
import { useReduced } from "@/components/motion/MotionRoot";
import { NotebookLoader } from "@/components/NotebookLoader";
import { fill } from "@/lib/insights";
import type { Dict, Lang } from "@/lib/i18n";
import { localDigits } from "@/lib/i18n";
import { sendLoginLink } from "@/lib/auth-actions";

/** Supabase allows one email per address per minute by default. */
const RESEND_SECONDS = 60;

const inkButton =
  "inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-green px-6 text-base font-bold text-paper shadow-[0_3px_0_color-mix(in_srgb,var(--green)_55%,#000)] transition-[translate,box-shadow] duration-200 hover:-translate-y-0.5 active:translate-y-px disabled:pointer-events-none disabled:opacity-70 motion-reduce:transition-none";

/**
 * Passwordless sign-in: one email field, then a "check your email" page. Supabase emails a link that
 * lands on /auth/confirm, which sets the session cookies. The send is a Server Action.
 */
export function LoginForm({ t, lang, linkFailed = false }: { t: Dict; lang: Lang; linkFailed?: boolean }) {
  const ids = useId();
  const reduced = useReduced();
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"email" | "sent">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(linkFailed ? t.linkFailed : undefined);
  const [notice, setNotice] = useState<string | undefined>();
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const id = window.setTimeout(() => setWait((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [wait]);

  async function send(again = false) {
    if (busy) return;
    if (!email.trim()) return setError(t.loginInvalidEmail);
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    const res = await sendLoginLink(email);
    setBusy(false);
    if (!res.ok) {
      return setError(res.reason === "rate_limit" ? t.loginRateLimited : res.reason === "invalid" ? t.loginInvalidEmail : t.loginError);
    }
    setWait(RESEND_SECONDS);
    setStep("sent");
    if (again) setNotice(t.linkResent);
  }

  const errId = `${ids}-err`;
  const enter = reduced ? { initial: false as const } : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] as const } };

  return (
    <section className="wrap grid min-h-[calc(100svh-4rem)] items-center gap-10 py-10 sm:py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:gap-16">
      <div className="mx-auto w-full max-w-[28rem] lg:mx-0">
        {step === "email" ? (
          <m.form
            key="email"
            {...enter}
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            noValidate
            className="grid gap-6"
          >
            <div className="grid gap-3">
              <h1 className="font-display text-[clamp(2.25rem,5vw,3rem)] leading-[1.15] font-bold text-balance">{t.loginTitle}</h1>
              <p className="text-lg leading-relaxed text-ink-2 text-pretty">{t.loginSub}</p>
            </div>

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
                className="h-14 w-full rounded-md border-[1.5px] border-input bg-paper px-4 text-start text-lg text-ink shadow-[inset_0_1px_0_rgb(0_0_0/0.04)] outline-none transition-[border-color,box-shadow] placeholder:text-pencil focus-visible:border-green focus-visible:ring-4 focus-visible:ring-green/20 aria-invalid:border-margin"
              />
              <FieldError id={errId} text={error} />
            </div>

            <button type="submit" disabled={busy} className={inkButton}>
              {busy ? <NotebookLoader size="sm" label={t.sendingLink} /> : t.sendLink}
            </button>

            <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-2">
              <li className="inline-flex items-center gap-2">
                <KeyRoundIcon className="size-4 text-green" aria-hidden />
                {t.loginNoPassword}
              </li>
              <li className="inline-flex items-center gap-2">
                <ShieldCheckIcon className="size-4 text-green" aria-hidden />
                {t.loginOneLink}
              </li>
            </ul>
          </m.form>
        ) : (
          <m.div key="sent" {...enter} className="grid gap-6" role="status">
            <span className="grid size-16 place-items-center rounded-full bg-green-soft text-green">
              <MailCheckIcon className="size-8" aria-hidden />
            </span>
            <div className="grid gap-3">
              <h1 className="font-display text-[clamp(2.25rem,5vw,3rem)] leading-[1.15] font-bold">{t.linkSentTitle}</h1>
              <p className="text-lg leading-relaxed text-ink-2">
                {t.linkSentBody}{" "}
                <b dir="ltr" className="font-semibold break-all text-ink">
                  {email.trim()}
                </b>
              </p>
              <p className="leading-relaxed text-ink-2">{t.linkSentHint}</p>
            </div>

            <div className="grid gap-2">
              <button
                type="button"
                onClick={() => void send(true)}
                disabled={busy || wait > 0}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-md border-[1.5px] border-green px-6 font-bold text-green transition-colors hover:bg-green-soft disabled:cursor-not-allowed disabled:border-rule disabled:text-ink-2 disabled:hover:bg-transparent"
              >
                {busy ? (
                  <NotebookLoader size="sm" label={t.sendingLink} />
                ) : wait > 0 ? (
                  <span aria-live="off">{fill(t.resendIn, { s: localDigits(wait, lang) })}</span>
                ) : (
                  <>
                    <RotateCcwIcon className="size-4" aria-hidden />
                    {t.resendLink}
                  </>
                )}
              </button>
              <FieldError id={errId} text={error} />
              {notice && <p className="text-sm text-green">{notice}</p>}
            </div>

            <button
              type="button"
              onClick={() => {
                setStep("email");
                setError(undefined);
                setNotice(undefined);
              }}
              className="inline-flex h-11 items-center gap-2 justify-self-start px-1 text-ink underline decoration-margin decoration-[1.5px] underline-offset-[7px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <ArrowLeftIcon className="size-4 rtl:rotate-180" aria-hidden />
              {t.changeEmail}
            </button>
          </m.div>
        )}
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
      <div className="absolute inset-0 translate-x-3 translate-y-3 rotate-[2.5deg] rounded-md bg-cover shadow-[var(--shadow-2)]" />
      <div className="page-settle relative -rotate-[1.5deg] overflow-hidden rounded-[3px] border border-rule bg-paper shadow-[0_18px_40px_-18px_rgb(0_0_0/0.45)] [--line:2.75rem]">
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
