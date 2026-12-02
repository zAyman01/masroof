"use server";

import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Sign-in runs on the server so the session lands in httpOnly cookies.
 */
export type AuthResult =
  | { ok: true }
  | { ok: false; reason: "invalid_email" | "invalid_password" | "invalid_credentials" | "rate_limit" | "failed" };

const emailSchema = z.email().max(254);
const passwordSchema = z.string().min(1).max(256);

/**
 * Returns a typed failure reason without leaking whether the email exists.
 */
export async function signInWithPassword(email: string, password: string): Promise<AuthResult> {
  const parsedEmail = emailSchema.safeParse(String(email).trim());
  if (!parsedEmail.success) return { ok: false, reason: "invalid_email" };

  const parsedPassword = passwordSchema.safeParse(String(password));
  if (!parsedPassword.success) return { ok: false, reason: "invalid_password" };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsedEmail.data,
    password: parsedPassword.data,
  });
  if (!error) return { ok: true };

  // The cause stays in the server log; credentials do not.
  console.error("signInWithPassword failed:", error.status, error.code, error.message);
  if (error.status === 429 || /rate.?limit/i.test(`${error.code} ${error.message}`)) {
    return { ok: false, reason: "rate_limit" };
  }
  if (error.code === "invalid_credentials" || error.status === 400) {
    return { ok: false, reason: "invalid_credentials" };
  }
  return { ok: false, reason: "failed" };
}
