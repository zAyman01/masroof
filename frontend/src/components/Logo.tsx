import { cn } from "@/lib/utils";

/** The Masroof mark: a coin-ring م with a check. Drawn in `currentColor`, so callers set the colour. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth={6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("size-8", className)}
    >
      <circle cx={36} cy={25} r={11} />
      <path d="M47 25V43q0 9-9 9H14" />
      <path d="M31 26l4 4 7-9" strokeWidth={4.5} />
    </svg>
  );
}

/** Mark alone, or mark plus the Arabic and Latin wordmark. Always announces itself as "Masroof". */
export function Logo({ variant = "full", className }: { variant?: "mark" | "full"; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-primary", className)}>
      <LogoMark />
      {variant === "full" ? (
        <span className="flex items-baseline gap-1.5 font-bold leading-none text-foreground" aria-hidden>
          <span className="hidden text-xl rtl:inline sm:inline sm:ltr:text-sm sm:ltr:font-semibold sm:ltr:text-muted-foreground">مصروف</span>
          <span className="hidden text-xl ltr:inline ltr:order-first sm:inline sm:rtl:text-sm sm:rtl:font-semibold sm:rtl:text-muted-foreground">Masroof</span>
        </span>
      ) : null}
      <span className="sr-only">Masroof مصروف</span>
    </span>
  );
}
