"use server";

import { z } from "zod";
import { normalizeDigits } from "@masroof/domain/text";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/** Sign-in runs on the server so the session lands in httpOnly cookies. Results carry no detail. */
export type AuthResult = { ok: boolean };

const emailSchema = z.email().max(254);

/** Step 1: email a one-time code (creates the account on first sign-in; signup is open). */
export async function sendLoginCode(email: string): Promise<AuthResult> {
  const parsed = emailSchema.safeParse(String(email).trim());
  if (!parsed.success) return { ok: false };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithOtp({ email: parsed.data, options: { shouldCreateUser: true } });
  return { ok: !error };
}

/** Step 2: exchange the 6-digit code for a session (set as cookies on this response). */
export async function verifyLoginCode(email: string, code: string): Promise<AuthResult> {
  const parsed = emailSchema.safeParse(String(email).trim());
  const token = normalizeDigits(String(code)).replace(/\s/g, "");
  if (!parsed.success || !/^\d{6}$/.test(token)) return { ok: false };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({ email: parsed.data, token, type: "email" });
  return { ok: !error };
}
