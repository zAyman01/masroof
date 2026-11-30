/**
 * Demo-only parse fallback. When `DEMO_PARSE_FALLBACK=1` (and not a production build), a failed
 * Gemini call in POST /api/parse returns the cached parse of the demo sentence
 * "صرفت ٢٥٠ بنزين وبعدين ١٢٠ سوبرماركت" instead of a 502, so a quota or network outage
 * does not break the live demo. The entries are model-shaped and still go through `postProcess`.
 *
 * It ignores what was actually said or typed: only enable it for the scripted demo.
 */
import type { RawEntry } from "./postprocess";

/** Gemini's parse of voice case 01 (tests/voice/cases.json), the demo sentence. Date is filled per request. */
export const DEMO_ENTRIES: readonly Omit<RawEntry, "date">[] = [
  { amount: "٢٥٠", type: "expense", merchant: "", note: "بنزين", category_guess: "transport_fuel", confidence: 0.95 },
  { amount: "١٢٠", type: "expense", merchant: "", note: "سوبرماركت", category_guess: "groceries", confidence: 0.95 },
];

export function demoFallbackEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.DEMO_PARSE_FALLBACK === "1" && env.NODE_ENV !== "production";
}

/** The cached demo entries dated `today`. */
export function demoEntries(today: string): RawEntry[] {
  return DEMO_ENTRIES.map((e) => ({ ...e, date: today }));
}
