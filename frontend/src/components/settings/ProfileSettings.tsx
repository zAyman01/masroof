"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { FieldError } from "@/components/FieldError";
import { LanguageField } from "@/components/LanguageField";
import { LoadCard, LoadErrorCard } from "@/components/LoadCard";
import { NumInput } from "@/components/NumInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { egpTextToPiasters, piastersToEgpText } from "@/lib/drafts";
import { applyLang, writeLangCookie } from "@/lib/lang-client";
import type { Dict, Lang } from "@/lib/i18n";
import { normalizeDigits } from "@masroof/domain/text";
import { setLang, useAppDispatch } from "@/store";
import { useSettingsQuery, useUpdateProfileLanguageMutation, useUpdateProfileMutation } from "@/store/api";

type Errors = Partial<Record<"name" | "salary" | "payDay" | "form", string>>;

/**
 * Name, salary and pay day. The editable fields are mounted only once the saved
 * settings have arrived, so a slow read can never present empty inputs over real data.
 */
export function ProfileSettings({ t, lang }: { t: Dict; lang: Lang }) {
  const { data, isError, isFetching, refetch } = useSettingsQuery();

  if (!data) {
    return isError && !isFetching ? (
      <LoadErrorCard message={t.profileLoadFailed} retryLabel={t.retry} onRetry={() => void refetch()} />
    ) : (
      <LoadCard label={t.loadingProfile} />
    );
  }

  return <ProfileForm key={`${data.name}|${data.salary}|${data.payDay}`} t={t} lang={lang} saved={data} />;
}

function ProfileForm({
  t,
  lang,
  saved,
}: {
  t: Dict;
  lang: Lang;
  saved: { name: string; language: Lang; salary: number; payDay: number };
}) {
  const ids = useId();
  const dispatch = useAppDispatch();
  const [name, setName] = useState(saved.name);
  const [language, setLanguage] = useState<Lang>(saved.language);
  const [salary, setSalary] = useState(piastersToEgpText(saved.salary));
  const [payDay, setPayDay] = useState(String(saved.payDay));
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
    if (egpTextToPiasters(salary) === null) next.salary = t.errSalary;
    const day = Number(normalizeDigits(payDay.trim()));
    if (!Number.isInteger(day) || day < 1 || day > 31) next.payDay = t.errPayDay;
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      await updateProfile({
        name: name.trim(),
        salary: salary.replace(/\s+/g, ""),
        payDay: Number(normalizeDigits(payDay.trim())),
      }).unwrap();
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

        <div className="space-y-2">
          <Label htmlFor={fieldId("salary")}>{t.salary}</Label>
          <NumInput
            id={fieldId("salary")}
            lang={lang}
            className="num h-11"
            inputMode="decimal"
            placeholder={t.placeholderSalary}
            value={salary}
            onChange={setSalary}
            aria-invalid={!!errors.salary}
            aria-describedby={errors.salary ? errId("salary") : undefined}
          />
          <FieldError id={errId("salary")} text={errors.salary} />
        </div>

        <div className="space-y-2">
          <Label htmlFor={fieldId("payDay")}>{t.payDay}</Label>
          <NumInput
            id={fieldId("payDay")}
            lang={lang}
            className="num h-11"
            inputMode="numeric"
            placeholder={t.placeholderPayDay}
            value={payDay}
            onChange={setPayDay}
            aria-invalid={!!errors.payDay}
            aria-describedby={`${fieldId("payDay")}-hint${errors.payDay ? ` ${errId("payDay")}` : ""}`}
          />
          <p id={`${fieldId("payDay")}-hint`} className="text-xs text-ink-2">
            {t.payDayHint}
          </p>
          <FieldError id={errId("payDay")} text={errors.payDay} />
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
