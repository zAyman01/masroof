# 0011. Self-Service Email/Password Auth

Status: accepted, superseded by [ADR 0020](0020-custom-auth-with-resend.md)

> Superseded. The product requirements in this record still hold (self-service email/password,
> confirmation, recovery isolation, anti-enumeration, scanner-safe confirmation), but Supabase
> Auth is no longer the provider. ADR 0020 replaces it with the API's own accounts and sessions.

## Context

Masroof is moving beyond a closed demo to a public product where anyone can create an **Auth Account**, confirm their email address, sign in, and recover a forgotten password while keeping Supabase session tokens strictly inside `httpOnly` cookies.

## Decision

- Remove all demo-only authentication and runtime fallback artifacts (`LoginForm` demo card, `seed-demo-user.ts`, `set-user-passwords.ts`, `DEMO_PARSE_FALLBACK`, and the **Demo Account** glossary term).
- Keep server-only Supabase SSR auth (`httpOnly` cookies via Next.js Server Actions and `proxy.ts`) across `/login`, `/signup`, `/forgot-password`, `/reset-password`, and `/auth/confirm`.
- Require email confirmation on **Sign-Up** (with custom SMTP in production); consume both `token_hash`+`type` and PKCE `code` links only on an explicit `POST` action on `/auth/confirm` (`Referrer-Policy: no-referrer`, `Cache-Control: no-store`, URL scrubbed via `history.replaceState`) so email security scanners cannot burn single-use links on `GET`.
- Enforce strict anti-enumeration across **Sign-In**, **Sign-Up** (`identities: []` and duplicate-email outcomes), **Password Recovery**, and confirmation resend, with an inline resend button when `signInWithPassword` returns `email_not_confirmed`.
- Enforce 8–72 UTF-8 byte passwords on **Sign-Up** and **Password Recovery** while keeping **Sign-In** permissive at 1+ characters.
- Isolate unfinished **Password Recovery** sessions via an `httpOnly` `masroof-recovery` cookie with a 7-day `Max-Age` and an embedded 30-minute logical expiry (`proxy.ts` blocks `/api/*` with `403`, restricts active recovery to `/reset-password` and sign-out/language routes, and fails closed to `/auth/signout` once expired). On password update, clear the cookie and revoke other sessions (`signOut({ scope: "others" })`, best-effort).
- Build all email callback URLs and root link redirects from a normalized server-only `APP_ORIGIN` env var (falling back to `NEXT_PUBLIC_APP_URL`, and `http://localhost:3000` only outside production) rather than trusting `Host` headers. The platform-injected origin fallback was removed by [ADR 0015](0015-migrate-hosting-to-render.md).
- Add in-process per-email (60s cooldown) and per-IP sliding-window throttling on auth Server Actions to mitigate Next.js server-IP aggregation against Supabase Auth.

## Considered Options

- **ADR 0010 (public demo account on `/login` without self-signup)**: Dropped because Masroof is no longer a closed judge demo.
- **Auto-confirm on Sign-Up without email verification**: Rejected because it allows email squatting, breaks **Password Recovery** on typos, and increases throwaway AI quota abuse.
- **Auto-verify on `GET /auth/confirm`**: Rejected because corporate and webmail link scanners prefetch `GET` URLs and silently burn single-use OTPs and PKCE codes.
- **Short `Max-Age` recovery cookie**: Rejected because cookie expiration while Supabase `sb-*` cookies remained valid would silently unlock full app access without resetting the password.

## Consequences

- Production requires custom SMTP in Supabase Auth, updated Confirm and Recovery email templates linking to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=signup` and `type=recovery`, and `${APP_ORIGIN}/auth/confirm` added to Supabase Redirect URLs.
- Because `backend/src/auth/verify.ts` validates JWTs statelessly via JWKS, `signOut({ scope: "others" })` revokes refresh tokens immediately while already-issued access JWTs on other devices remain valid until their `exp` (shorten Supabase JWT expiry, e.g. 15 minutes, to narrow this window).
- In-memory frontend throttling bounds abuse per server instance; enable Cloudflare Turnstile in Supabase Auth once public traffic grows.
