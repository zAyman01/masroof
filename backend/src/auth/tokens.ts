import { createHash, randomBytes, randomUUID } from "node:crypto";

/**
 * Opaque bearer secrets (refresh tokens, emailed link tokens) are random 256-bit values.
 * Only their SHA-256 hash is ever stored, so a database leak does not leak usable tokens.
 */
export const OPAQUE_TOKEN_BYTES = 32;

export function newOpaqueToken(bytes: number = OPAQUE_TOKEN_BYTES): string {
  return randomBytes(bytes).toString("base64url");
}

export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function newId(): string {
  return randomUUID();
}
