"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { FieldError } from "@/components/FieldError";
import { LanguageField } from "@/components/LanguageField";
import { LoadCard, LoadErrorCard } from "@/components/LoadCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { applyLang, writeLangCookie } from "@/lib/lang-client";
import type { Dict, Lang } from "@/lib/i18n";
import { setLang, useAppDispatch } from "@/store";
import { useSettingsQuery, useUpdateProfileLanguageMutation, useUpdateProfileMutation } from "@/store/api";

type Errors = Partial<Record<"name" | "form", string>>;

export function ProfileSettings({ t }: { t: Dict }) {
  const { data, isError, isFetching, refetch } = useSettingsQuery();

  if (!data) {
    return isError && !isFetching ? (
      <LoadErrorCard message={t.profileLoadFailed} retryLabel={t.retry} onRetry={() => void refetch()} />
    ) : (
      <LoadCard label={t.loadingProfile} />
    );
  }

  return <ProfileForm key={data.name} t={t} saved={data} />;
}

function ProfileForm({
  t,
  saved,
}: {
  t: Dict;
  saved: { name: string; language: Lang };
}) {
  const ids = useId();
  const dispatch = useAppDispatch();
  const [name, setName] = useState(saved.name);
  const [language, setLanguage] = useState<Lang>(saved.language);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [updateProfile] = useUpdateProfileMutation();
  const [updateProfileLanguage] = useUpdateProfileLanguageMutation();

  const fieldId = (key: string) => `${ids}-${key}`;
  const errId = (key: string) => `${ids}-${key}-err`;

  function onLanguage(l: Lang) {
    if (l === language) return;
    setLanguage(l);
    writeLangCookie(l);
    dispatch(setLang(l));
    applyLang(l);
    // The cookie already drives this screen, so a failed profile write must not block the switch.
    void updateProfileLanguage({ language: l }).unwrap().catch(() => undefined);
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const next: Errors = {};
    if (!name.trim()) next.name = t.errName;
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      await updateProfile({ name: name.trim() }).unwrap();
      setErrors({});
      toast.success(t.profileSaved);
    } catch {
      setErrors({ form: t.errSaveFailed });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={fieldId("title")}>
      <form onSubmit={onSubmit} noValidate className="sheet ruled pad-margin grid gap-5 py-6 pe-5 sm:grid-cols-2">
        <div className="space-y-1 sm:col-span-2">
          <h2 id={fieldId("title")} className="font-display text-2xl font-bold">
            {t.profileSectionTitle}
          </h2>
          <p className="text-sm text-ink-2">{t.profileSectionHint}</p>
        </div>

        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor={fieldId("name")}>{t.name}</Label>
          <Input
            id={fieldId("name")}
            className="h-11"
            placeholder={t.placeholderName}
            value={name}
            maxLength={60}
            autoComplete="given-name"
            onChange={(e) => setName(e.target.value)}
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? errId("name") : undefined}
          />
          <FieldError id={errId("name")} text={errors.name} />
        </div>

        <div className="sm:col-span-2">
          <LanguageField t={t} value={language} disabled={busy} onChange={onLanguage} />
        </div>

        <div className="space-y-3 sm:col-span-2">
          <FieldError id={errId("form")} text={errors.form} />
          <Button type="submit" className="h-12 w-full text-base sm:w-auto sm:px-8" disabled={busy} aria-busy={busy}>
            {busy ? t.saving : t.profileSave}
          </Button>
        </div>
      </form>
    </section>
  );
}
