import { cn } from "@/lib/utils";

/**
 * The Masroof Daftar Folio & Note emblem: a tailored ledger folio with crimson stitch seam and
 * gold clasp revealing a Nile-green currency slip. Bound to live CSS theme variables so Day/Night
 * View Transitions animate smoothly.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden
      className={cn("size-8 shrink-0", className)}
    >
      <rect x={14} y={10} width={34} height={17} rx={3} fill="var(--green)" stroke="var(--ink)" strokeWidth={2.1} />
      <rect x={17} y={13} width={28} height={11} rx={1.5} stroke="var(--paper)" strokeWidth={1.2} opacity={0.65} />
      <circle cx={31} cy={18.5} r={4} fill="var(--foil)" stroke="var(--ink)" strokeWidth={1.2} />
      <rect x={10} y={21} width={42} height={31} rx={4} fill="var(--paper-2)" stroke="var(--ink)" strokeWidth={2.2} />
      <line x1={14} y1={26} x2={48} y2={26} stroke="var(--margin)" strokeWidth={1.8} strokeDasharray="4 2.5" strokeLinecap="round" />
      <line x1={15} y1={34} x2={34} y2={34} stroke="var(--rule)" strokeWidth={1.8} strokeLinecap="round" />
      <line x1={15} y1={41} x2={34} y2={41} stroke="var(--rule)" strokeWidth={1.8} strokeLinecap="round" />
      <rect x={39} y={31} width={16} height={11} rx={3} fill="var(--foil)" stroke="var(--ink)" strokeWidth={2} />
      <circle cx={45.5} cy={36.5} r={2.2} fill="var(--ink)" />
    </svg>
  );
}

/** Mark alone, or mark plus the Arabic (Playpen) and Latin (Alexandria) wordmark. Always announces itself as "Masroof مصروف". */
export function Logo({ variant = "full", className }: { variant?: "mark" | "full"; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-primary", className)}>
      <LogoMark />
      {variant === "full" ? (
        <span className="flex items-baseline gap-1.5 leading-none text-foreground" aria-hidden>
          <span className="hidden font-display text-xl font-bold rtl:inline sm:inline sm:ltr:text-sm sm:ltr:font-semibold sm:ltr:text-muted-foreground">مصروف</span>
          <span className="hidden font-sans text-xl font-bold ltr:inline ltr:order-first sm:inline sm:rtl:text-sm sm:rtl:font-semibold sm:rtl:text-muted-foreground">Masroof</span>
        </span>
      ) : null}
      <span className="sr-only">Masroof مصروف</span>
    </span>
  );
}
