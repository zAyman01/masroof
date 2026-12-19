"use client";

import { useId } from "react";
import type { Dict, Lang } from "@/lib/i18n";

/** The Arabic/English choice, shared by onboarding and settings. */
export function LanguageField({
  t,
  value,
  disabled,
  onChange,
}: {
  t: Dict;
  value: Lang;
  disabled?: boolean;
  onChange: (lang: Lang) => void;
}) {
  const name = useId();
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-medium">{t.language}</legend>
      <div className="grid grid-cols-2 gap-2">
        {(["ar", "en"] as const).map((l) => (
          <label
            key={l}
            className="flex h-11 cursor-pointer items-center justify-center rounded-sm border border-rule text-sm font-medium transition-colors has-checked:border-green has-checked:bg-green-soft has-checked:text-green has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
          >
            <input
              type="radio"
              name={name}
              value={l}
              checked={value === l}
              disabled={disabled}
              onChange={() => onChange(l)}
              className="sr-only"
            />
            {l === "ar" ? t.languageAr : t.languageEn}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
