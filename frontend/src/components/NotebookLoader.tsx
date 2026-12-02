import { cn } from "@/lib/utils";

/**
 * A small green notebook whose pages keep turning while ink lines write and unwrite. Pure CSS
 * (keyframes `nb-leaf`, `nb-scrib`, `nb-dot` in globals.css), so it works in server and client
 * components alike. Pages turn toward the inline end and mirror in LTR. Under reduced motion it is
 * a still, open notebook with its caption.
 */
export function NotebookLoader({ label, size = "md", className }: { label: string; size?: "sm" | "md"; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cn("nb-loader", size === "sm" ? "nb-sm" : "nb-md", className)}>
      <NotebookArt />
      <p className={size === "sm" ? "sr-only" : "nb-caption"}>
        {label}
        <span aria-hidden className="nb-dot">.</span>
        <span aria-hidden className="nb-dot">.</span>
        <span aria-hidden className="nb-dot">.</span>
      </p>
    </div>
  );
}

/** The notebook drawing alone. Wrapped in `.nb-still` it stays open and motionless (offline page). */
export function NotebookArt() {
  return (
  <div className="nb" aria-hidden>
    <div className="nb-cover" />
    <div className="nb-half nb-half-start" />
    <div className="nb-half nb-half-end" />
    <svg className="nb-scrib" viewBox="0 0 44 60" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <path d="M42 8 C30 6 18 10 4 8" />
      <path d="M42 22 C28 20 16 24 8 22" />
      <path d="M42 36 C32 34 20 38 12 36" />
    </svg>
    <div className="nb-leaf" />
    <div className="nb-leaf" />
    <div className="nb-leaf" />
    <div className="nb-spine" />
  </div>
  );
}
