"use client";

import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { localDigits, type Lang } from "@/lib/i18n";
import { normalizeDigits } from "@masroof/domain/text";

/**
 * A numeric text field: Arabic-Indic digits while the interface is Arabic, but the value the
 * form holds (and sends) is always Latin digits with `.` as the decimal separator, which is
 * what the money parsers expect. Accepts either digit set as input, so an Arabic keyboard works.
 */
export function NumInput({
  lang,
  value,
  onChange,
  ...props
}: Omit<ComponentProps<typeof Input>, "value" | "onChange"> & {
  lang: Lang;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      {...props}
      value={localDigits(value, lang)}
      onChange={(e) => onChange(normalizeDigits(e.target.value))}
    />
  );
}
