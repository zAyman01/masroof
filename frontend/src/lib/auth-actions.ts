"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Sign-in runs on the server so the session lands in httpOnly cookies. A failure says only whether
 * Supabase refused for sending too many emails (try later) or for anything else.
 */
export type AuthResult = { ok: true } | { ok: false; reason: "invalid" | "rate_limit" | "failed" };

const emailSchema = z.email().max(254);

/**
 * Emails a sign-in link (creates the account on first sign-in; signup is open). The link lands on
 * /auth/confirm on this same origin, which must be in the project's allowed redirect URLs; that
 * route exchanges it for the session cookies.
 */
export async function sendLoginLink(email: string): Promise<AuthResult> {
  const parsed = emailSchema.safeParse(String(email).trim());
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const supabase = await createSupabaseServerClient();
  const origin = (await headers()).get("origin");
  const emailRedirectTo = origin ? `${origin}/auth/confirm` : undefined;
  const { error } = await supabase.auth.signInWithOtp({ email: parsed.data, options: { shouldCreateUser: true, emailRedirectTo } });
  if (!error) return { ok: true };
  // The cause stays in the server log; the address does not.
  console.error("sendLoginLink failed:", error.status, error.code, error.message);
  const limited = error.status === 429 || /rate.?limit/i.test(`${error.code} ${error.message}`);
  return { ok: false, reason: limited ? "rate_limit" : "failed" };
}
