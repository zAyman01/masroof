export const MIN_PASSWORD_CHARS = 8;
export const MAX_PASSWORD_BYTES = 72;

export type PasswordValidationResult =
  | "ok"
  | "password_too_short"
  | "password_too_long"
  | "password_mismatch";

const encoder = new TextEncoder();

export function utf8ByteLength(value: string): number {
  return encoder.encode(value).length;
}

export function validateNewPassword(password: string, confirmPassword: string): PasswordValidationResult {
  if (password.length < MIN_PASSWORD_CHARS) return "password_too_short";
  if (utf8ByteLength(password) > MAX_PASSWORD_BYTES) return "password_too_long";
  if (password !== confirmPassword) return "password_mismatch";
  return "ok";
}
