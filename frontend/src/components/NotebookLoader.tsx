import { cn } from "@/lib/utils";

/** A looped cursive line (a prolate cycloid), 120×50, written from the inline-start edge. */
const SCRIBBLE =
  "M10 21.9 L9.2 22.3 L8.5 23.1 L7.9 24.3 L7.6 25.7 L7.7 27.4 L8.1 29.2 L8.9 31.1 L10.1 33.1 L11.8 35 L13.8 36.7 L16.2 38.2 L18.8 39.4 L21.7 40.3 L24.8 40.8 L27.8 40.9 L30.8 40.6 L33.7 39.9 L36.4 38.9 L38.8 37.6 L40.9 36 L42.5 34.3 L43.7 32.5 L44.6 30.8 L45 29.1 L45 27.5 L44.8 26.2 L44.2 25.2 L43.5 24.5 L42.7 24.1 L41.9 24.1 L41.2 24.5 L40.6 25.2 L40.3 26.1 L40.3 27.4 L40.7 28.8 L41.5 30.3 L42.7 31.8 L44.4 33.2 L46.4 34.5 L48.8 35.6 L51.4 36.5 L54.3 37 L57.3 37.2 L60.4 36.9 L63.4 36.4 L66.3 35.4 L69 34.2 L71.4 32.7 L73.5 31 L75.1 29.1 L76.4 27.2 L77.2 25.4 L77.7 23.6 L77.7 22.1 L77.4 20.8 L76.9 19.8 L76.2 19.1 L75.4 18.9 L74.6 19.1 L73.9 19.6 L73.3 20.5 L73 21.8 L73 23.3 L73.4 25 L74.2 26.8 L75.4 28.7 L77 30.5 L79 32.2 L81.4 33.7 L84 35 L86.9 35.9 L89.9 36.6 L93 36.8 L96 36.7 L98.9 36.2 L101.6 35.4 L104 34.3 L106.1 33 L107.8 31.6 L109 30.1 L109.9 28.6 L110.3 27.2 L110.4 25.9 L110.1 24.9 L109.6 24.2 L108.9 23.8 L108.1 23.8 L107.3 24.1 L106.6 24.8 L106 25.8";

/**
 * Something is on its way: the black pen nib writes one looped line along a rule, lifts, and starts
 * again. The ink and the nib share one path and one timing (keyframes `nb-ink`, `nb-nib` in
 * globals.css), so the tip is always where the ink ends. Pure CSS, so it works in server and client
 * components alike; it mirrors in RTL so it writes the way the page reads. Under reduced motion it is
 * the finished line with its caption.
 */
export function NotebookLoader({ label, size = "md", className }: { label: string; size?: "sm" | "md"; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cn("nb-loader", size === "sm" ? "nb-sm" : "nb-md", className)}>
      <NotebookArt />
      <p className={size === "sm" ? "sr-only" : "nb-caption"}>{label}</p>
    </div>
  );
}

/** The drawing alone. Wrapped in `.nb-still` it rests as a finished line (offline, error and not-found pages). */
export function NotebookArt() {
  return (
    <div className="nb" aria-hidden>
      <svg viewBox="0 0 120 50" width="120" height="50" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 44.5 H118" stroke="var(--rule)" strokeWidth="1.2" />
        <path className="nb-ink ballpoint" d={SCRIBBLE} pathLength={1} stroke="currentColor" strokeWidth="2.2" />
      </svg>
      <span className="nb-nib" style={{ offsetPath: `path("${SCRIBBLE}")` }} />
    </div>
  );
}
