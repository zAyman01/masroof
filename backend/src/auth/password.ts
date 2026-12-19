import { Algorithm, hash, verify } from "@node-rs/argon2";
import {
  PASSWORD_MAX_CHARS,
  PASSWORD_MIN_CHARS,
  passwordStrength,
} from "@masroof/domain/password-strength";

/**
 * Password hashing (argon2id) and the server-side strength check.
 *
 * The strength rules live in `@masroof/domain/password-strength`, shared with the meter in
 * the browser, so the API and the form agree on what "medium" means. The API never trusts the
 * browser's verdict: every new password is checked here.
 */
export { PASSWORD_MAX_CHARS, PASSWORD_MIN_CHARS };

/** OWASP recommendation: argon2id, 19 MiB, 2 passes, 1 lane. */
export const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export const PASSWORD_MAX_LENGTH_INPUT = 256;

/**
 * A valid argon2id hash of a throwaway string. Sign-in verifies against it when the email has
 * no account, so "unknown email" costs the same time as "wrong password".
 */
export const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$UsAGuRusk2ejLKJePr+ntQ$oYzQ3J5bC80dUb6mVgdLHgYoMFU1COu1ClPui+svFt0";

export type PasswordValidationResult =
  | "ok"
  | "password_too_short"
  | "password_too_long"
  | "password_mismatch"
  | "weak_password";

export type ValidatePasswordOptions = {
  /** Words the password must not contain (email local part, product name, ...). */
  contextWords?: readonly string[];
};

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/** Returns false for a wrong password or an unreadable hash; never throws on bad input. */
export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

/** Burns the same argon2 work as a real check, for a sign-in against a missing account. */
export async function verifyDummyPassword(password: string): Promise<void> {
  await verifyPassword(DUMMY_PASSWORD_HASH, password);
}

/**
 * Checks a new password against the confirmation field, the length bounds, and the shared
 * strength floor (`medium` or better). Does not check the breach corpus (that is async/network).
 */
export function validateNewPassword(
  password: string,
  confirmPassword: string,
  options: ValidatePasswordOptions = {},
): PasswordValidationResult {
  if (password.length < PASSWORD_MIN_CHARS) return "password_too_short";
  if (password.length > PASSWORD_MAX_CHARS) return "password_too_long";
  if (password !== confirmPassword) return "password_mismatch";
  if (passwordStrength(password, { contextWords: options.contextWords }).level === "weak") {
    return "weak_password";
  }
  return "ok";
}
