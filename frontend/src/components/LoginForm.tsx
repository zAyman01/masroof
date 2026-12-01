"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { FieldError } from "@/components/FieldError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Dict } from "@/lib/i18n";
import { sendLoginCode, verifyLoginCode } from "@/lib/auth-actions";

/**
 * Email one-time code sign-in: email, then the 6-digit code. Works inside an installed PWA.
 * Both steps are Server Actions, so the session is stored in httpOnly cookies.
 */
export function LoginForm({ t }: { t: Dict }) {
  const router = useRouter();
  const ids = useId();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function sendCode(ev: React.FormEvent) {
    ev.preventDefault();
    if (!email.trim()) return setError(t.loginError);
    setBusy(true);
    setError(undefined);
    const { ok } = await sendLoginCode(email);
    setBusy(false);
    if (!ok) return setError(t.loginError);
    setStep("code");
  }

  async function verify(ev: React.FormEvent) {
    ev.preventDefault();
    setBusy(true);
    setError(undefined);
    const { ok } = await verifyLoginCode(email, code);
    if (!ok) {
      setBusy(false);
      return setError(t.loginError);
    }
    router.replace("/");
    router.refresh();
  }

  const errId = `${ids}-err`;
  return (
    <form onSubmit={step === "email" ? sendCode : verify} noValidate className="mx-auto max-w-sm space-y-6 py-10">
      <h1 className="text-2xl font-bold leading-snug sm:text-3xl">{t.loginTitle}</h1>
      <div className="space-y-4 rounded-2xl bg-card p-5 shadow-[var(--shadow-1)] ring-1 ring-border">
        <div className="space-y-2">
          <Label htmlFor={`${ids}-email`}>{t.emailLabel}</Label>
          <Input
            id={`${ids}-email`}
            className="h-11"
            type="email"
            dir="ltr"
            autoComplete="email"
            value={email}
            disabled={step === "code"}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!error && step === "email"}
            aria-describedby={error ? errId : undefined}
          />
        </div>
        {step === "code" && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground" role="status">
              {t.codeSent}
            </p>
            <Label htmlFor={`${ids}-code`}>{t.codeLabel}</Label>
            <Input
              id={`${ids}-code`}
              className="num h-11 tracking-widest"
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-invalid={!!error}
              aria-describedby={error ? errId : undefined}
            />
          </div>
        )}
        <FieldError id={errId} text={error} />
      </div>
      <Button type="submit" disabled={busy} className="h-12 w-full text-base">
        {step === "email" ? t.sendCode : t.verifyCode}
      </Button>
    </form>
  );
}
