"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { FieldError } from "@/components/FieldError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Dict } from "@/lib/i18n";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { normalizeDigits } from "@masroof/domain/text";

/** Email one-time code sign-in: email, then the 6-digit code. Works inside an installed PWA. */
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
    const { error } = await createSupabaseBrowserClient().auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: true },
    });
    setBusy(false);
    if (error) return setError(t.loginError);
    setStep("code");
  }

  async function verify(ev: React.FormEvent) {
    ev.preventDefault();
    const token = normalizeDigits(code).replace(/\s/g, "");
    if (!/^\d{6}$/.test(token)) return setError(t.loginError);
    setBusy(true);
    setError(undefined);
    const { error } = await createSupabaseBrowserClient().auth.verifyOtp({ email: email.trim(), token, type: "email" });
    if (error) {
      setBusy(false);
      return setError(t.loginError);
    }
    router.replace("/");
    router.refresh();
  }

  const errId = `${ids}-err`;
  return (
    <form onSubmit={step === "email" ? sendCode : verify} noValidate className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-bold leading-snug sm:text-3xl">{t.loginTitle}</h1>
      <div className="space-y-4 rounded-2xl bg-card p-5 ring-1 ring-border">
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
