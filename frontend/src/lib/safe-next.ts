/** A redirect target that stays on this site: starts with a single "/" and has no backslash. Anything else is "/". */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  return next;
}
