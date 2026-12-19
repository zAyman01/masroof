"use client";

import { passwordStrength, type PasswordRule, type PasswordStrengthLevel } from "@masroof/domain/password-strength";
import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** How many of the three segments a level fills. */
const SEGMENTS: Record<PasswordStrengthLevel, number> = { weak: 1, medium: 2, strong: 3 };

/**
 * Live strength meter for a new password.
 *
 * It calls the same `@masroof/domain/password-strength` module the API enforces, so the browser
 * and the server agree on what "medium" means; the API still re-checks every password. The bar is
 * decorative (`aria-hidden`) and the verdict plus the unmet rules are real text, so a screen
 * reader hears the same information the colours show.
 */
export function PasswordStrengthMeter({ password, t }: { password: string; t: Dict }) {
  if (!password) return null;

  const { level, unmet } = passwordStrength(password);
  const label =
    level === "strong" ? t.passwordStrengthStrong : level === "medium" ? t.passwordStrengthMedium : t.passwordStrengthWeak;
  const textTone = level === "strong" ? "text-green" : level === "medium" ? "text-amber" : "text-margin";
  const fillTone = level === "strong" ? "bg-green" : level === "medium" ? "bg-amber" : "bg-margin";
  const ruleText: Record<PasswordRule, string> = {
    length: t.passwordRuleLength,
    variety: t.passwordRuleVariety,
    patterns: t.passwordRulePatterns,
    common: t.passwordRuleCommon,
    personal: t.passwordRulePersonal,
  };

  return (
    <div className="grid gap-1.5">
      <div className="flex gap-1.5" aria-hidden="true">
        {[0, 1, 2].map((segment) => (
          <span
            key={segment}
            className={cn("h-1.5 flex-1 rounded-full bg-rule/60", segment < SEGMENTS[level] && fillTone)}
          />
        ))}
      </div>
      <p aria-live="polite" className={cn("text-xs font-bold", textTone)}>
        {label}
      </p>
      {unmet.length > 0 && (
        <ul className="grid gap-0.5 text-xs text-ink-2">
          {unmet.map((rule) => (
            <li key={rule}>{ruleText[rule]}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
