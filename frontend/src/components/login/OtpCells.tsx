"use client";

import { useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import { applyOtp, otpCode } from "@/lib/otp";
import { cn } from "@/lib/utils";

/**
 * Six ledger cells for the sign-in code. Typing advances, backspace on an empty cell goes back,
 * paste or SMS/email autofill into any cell fills them all (`applyOtp`). `onComplete` fires when
 * the sixth digit lands; the caller guards against double submission.
 */
export function OtpCells({
  value,
  onChange,
  onComplete,
  disabled,
  labels,
  groupLabel,
  invalid,
  describedBy,
}: {
  value: string[];
  onChange: (cells: string[]) => void;
  onComplete: (code: string) => void;
  disabled: boolean;
  labels: string[];
  groupLabel: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const apply = (index: number, input: string) => {
    const r = applyOtp(value, index, input);
    onChange(r.cells);
    refs.current[r.focus]?.focus();
    const code = otpCode(r.cells);
    if (code) onComplete(code);
  };
  const onKeyDown = (i: number) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && value[i] === "" && i > 0) {
      e.preventDefault();
      const next = [...value];
      next[i - 1] = "";
      onChange(next);
      refs.current[i - 1]?.focus();
    }
  };
  const onPaste = (i: number) => (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    apply(i, e.clipboardData.getData("text"));
  };
  return (
    <div role="group" aria-label={groupLabel} dir="ltr" className="grid max-w-[360px] grid-cols-6 border-[1.5px] border-ink-2">
      {value.map((c, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={c}
          onChange={(e) => apply(i, e.target.value)}
          onKeyDown={onKeyDown(i)}
          onPaste={onPaste(i)}
          onFocus={(e) => e.target.select()}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          autoFocus={i === 0}
          disabled={disabled}
          aria-label={labels[i]}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={cn(
            "aspect-[5/6] min-w-0 border-0 border-e border-rule bg-transparent num text-center text-2xl font-bold text-blue outline-none last:border-e-0 focus:bg-green-soft disabled:opacity-60",
          )}
        />
      ))}
    </div>
  );
}
