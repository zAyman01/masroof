"use client";

import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { FieldError } from "@/components/FieldError";
import { Flyleaf } from "@/components/login/Flyleaf";
import { NotebookCover } from "@/components/login/NotebookCover";
import { OtpCells } from "@/components/login/OtpCells";
import { useDir } from "@/components/motion/MotionRoot";
import { Stamp } from "@/components/motion/Stamp";
import { NotebookLoader } from "@/components/NotebookLoader";
import { fill } from "@/lib/insights";
import type { Dict, Lang } from "@/lib/i18n";
import { localDigits } from "@/lib/i18n";
import { otpCode, submitGate } from "@/lib/otp";
import { sendLoginCode, verifyLoginCode } from "@/lib/auth-actions";

const EMPTY = ["", "", "", "", "", ""];
const inkButton =
  "inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-green px-6 text-base font-bold text-paper shadow-[0_3px_0_color-mix(in_srgb,var(--green)_55%,#000)] outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px disabled:pointer-events-none disabled:opacity-80 motion-reduce:transition-none";

/**
 * Email one-time code sign-in as opening the notebook: a cover swings open, the flyleaf takes the
 * owner's name from the email, then the code goes into six ledger cells. Works inside an installed
 * PWA. Both steps are Server Actions, so the session is stored in httpOnly cookies.
 */
export function LoginForm({ t, lang }: { t: Dict; lang: Lang }) {
  const router = useRouter();
  const ids = useId();
  const dir = useDir();
  const reduced = useReducedMotion() ?? false;
  const [email, setEmail] = useState("");
  const [cells, setCells] = useState(EMPTY);
  const [step, setStep] = useState<"email" | "code" | "done">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [shakes, setShakes] = useState(0);
  // Synchronous guard: autofill can complete the cells twice before `busy` re-renders.
  const [gate] = useState(submitGate);

  async function sendCode(ev: React.FormEvent) {
    ev.preventDefault();
    if (!email.trim()) return setError(t.loginError);
    setBusy(true);
    setError(undefined);
    const { ok } = await sendLoginCode(email);
    setBusy(false);
    if (!ok) return setError(t.loginError);
    setCells(EMPTY);
    setStep("code");
  }

  async function verify(code: string | null) {
    if (!code) return setError(t.loginError);
    if (!gate.enter()) return;
    setBusy(true);
    setError(undefined);
    const { ok } = await verifyLoginCode(email, code);
    if (!ok) {
      gate.release();
      setBusy(false);
      setCells(EMPTY);
      setShakes((n) => n + 1);
      return setError(t.loginError);
    }
    setStep("done");
    router.replace("/");
    router.refresh();
  }

  const errId = `${ids}-err`;
  const slide = reduced ? 0 : dir === "rtl" ? -40 : 40;
  const labels = EMPTY.map((_, i) => fill(t.otpDigit, { n: localDigits(i + 1, lang) }));
  return (
    <div className="relative mx-auto my-6 max-w-5xl [perspective:2200px] sm:my-10">
      <NotebookCover title={t.coverTitle} sub={t.coverSub} />
      <div className="sheet grain foxing grid min-h-[min(680px,80vh)] lg:grid-cols-2">
        <Flyleaf t={t} lang={lang} email={email} />
        <div className="ruled pad-margin grid content-center py-8 pe-5 lg:py-12 lg:pe-10">
          {step === "email" && (
            <form onSubmit={sendCode} noValidate className="grid max-w-md gap-4">
              <h1 className="font-display text-[clamp(2rem,4.4vw,2.75rem)] leading-tight font-bold">{t.loginTitle}</h1>
              <p className="text-ink-2">{t.loginSub}</p>
              <div className="grid gap-0.5">
                <label htmlFor={`${ids}-email`} className="text-sm font-bold text-margin">
                  {t.emailLabel}
                </label>
                <input
                  id={`${ids}-email`}
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={!!error}
                  aria-describedby={error ? errId : undefined}
                  className="h-14 w-full border-0 border-b-2 border-ink-2 bg-transparent px-0.5 text-xl text-blue outline-none transition-colors placeholder:text-base placeholder:text-pencil focus:border-green focus-visible:ring-0"
                />
              </div>
              <FieldError id={errId} text={error} />
              <button type="submit" disabled={busy} className={inkButton}>
                {busy ? <NotebookLoader size="sm" label={t.sendingCode} /> : t.sendCode}
              </button>
            </form>
          )}

          {step === "code" && (
            <m.form
              key="code"
              initial={{ x: slide, opacity: reduced ? 1 : 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={{ duration: reduced ? 0 : 0.6, ease: [0.22, 1, 0.36, 1] }}
              onSubmit={(e) => {
                e.preventDefault();
                void verify(otpCode(cells));
              }}
              noValidate
              className="grid max-w-md gap-4"
            >
              <h1 className="font-display text-[clamp(2rem,4.4vw,2.75rem)] leading-tight font-bold">{t.loginCodeTitle}</h1>
              <p className="text-ink-2" role="status">
                {t.codeSent}{" "}
                <b dir="ltr" className="font-semibold text-ink">
                  {email}
                </b>
              </p>
              <m.div
                key={shakes}
                initial={{ x: 0 }}
                animate={shakes && !reduced ? { x: [0, -8, 8, -8, 0] } : { x: 0 }}
                transition={{ duration: 0.4 }}
              >
                <OtpCells
                  value={cells}
                  onChange={setCells}
                  onComplete={(code) => void verify(code)}
                  disabled={busy}
                  labels={labels}
                  groupLabel={t.otpGroup}
                  invalid={!!error}
                  describedBy={error ? errId : undefined}
                />
              </m.div>
              <FieldError id={errId} text={error} />
              <button type="submit" disabled={busy} className={inkButton}>
                {busy ? <NotebookLoader size="sm" label={t.checkingCode} /> : t.verifyCode}
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep("email");
                  setError(undefined);
                }}
                className="inline-flex h-11 items-center justify-self-start px-1.5 text-ink underline decoration-margin decoration-[1.5px] underline-offset-[7px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {t.changeEmail}
              </button>
            </m.form>
          )}

          {step === "done" && (
            <div className="grid justify-items-start gap-4" role="status">
              <Stamp rotate={-7} className="text-3xl">
                {t.welcomeStamp}
              </Stamp>
              <p className="font-display text-3xl font-bold">{t.welcomeBody}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
