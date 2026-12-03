import { cn } from "@/lib/utils";

/**
 * The Masroof Folio & Note mark (ADR 0007 concept, simplified in ADR 0008): a green folio cover with a
 * gold clasp over a ruled paper body, a crimson stitch seam and a gold currency slip. Flat shapes bound
 * to live CSS theme variables so Day/Night View Transitions animate smoothly.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden
      className={cn("size-8 shrink-0", className)}
    >
      <rect x={10} y={24} width={44} height={30} rx={5} fill="var(--paper-2)" stroke="var(--ink)" strokeWidth={2.4} />
      <line x1={15} y1={36} x2={49} y2={36} stroke="var(--margin)" strokeWidth={2.2} strokeDasharray="4 3" strokeLinecap="round" />
      <line x1={15} y1={45} x2={28} y2={45} stroke="var(--rule)" strokeWidth={2} strokeLinecap="round" />
      <rect x={34} y={41} width={15} height={9} rx={2.5} fill="var(--foil)" stroke="var(--ink)" strokeWidth={2} />
      <rect x={14} y={10} width={36} height={20} rx={4} fill="var(--green)" stroke="var(--ink)" strokeWidth={2.4} />
      <circle cx={32} cy={20} r={4.5} fill="var(--foil)" />
    </svg>
  );
}

/** Mark alone, or mark plus the single active-language wordmark ("مصروف" in Arabic/RTL, "Masroof" in English/LTR). */
export function Logo({ variant = "full", className }: { variant?: "mark" | "full"; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-primary", className)}>
      <LogoMark />
      {variant === "full" ? (
        <span className="leading-none text-foreground">
          <span className="hidden font-display text-xl font-bold rtl:inline">مصروف</span>
          <span className="hidden font-sans text-xl font-bold ltr:inline">Masroof</span>
        </span>
      ) : (
        <span className="sr-only">
          <span className="hidden rtl:inline">مصروف</span>
          <span className="hidden ltr:inline">Masroof</span>
        </span>
      )}
    </span>
  );
}
