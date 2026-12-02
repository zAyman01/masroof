/**
 * A redirect target that stays on this site: starts with a single "/", with no backslash, space or
 * control character (the URL parser strips tab and newlines, which would turn "/\t/x.com" into "//x.com").
 * Anything else is "/".
 */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || /[\\\x00-\x20\x7f]/.test(next)) return "/";
  return next;
}
