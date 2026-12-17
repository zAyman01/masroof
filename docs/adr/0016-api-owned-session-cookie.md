# 0016. API-Owned Session Cookie

Status: accepted, superseded by [ADR 0020](0020-custom-auth-with-resend.md)

> Superseded. The API still owns the session cookie, but the tokens are now minted and rotated by
> the API itself instead of being relayed from Supabase Auth. ADR 0020 records the new model.

## Context

The frontend is becoming a static export (ADR 0017). A static site has no server, so the pieces of
Masroof's authentication that live in Next.js today cannot stay there: `src/proxy.ts` refreshes the
Supabase session and injects the user's Bearer token, `src/lib/auth-actions.ts` exposes sign-in,
sign-up and recovery as Server Actions, and `src/app/auth/signout/route.ts` signs the user out.
The browser will call the API directly instead, which means the API has to own the session and
decide what a legitimate request looks like.

Until now the API only accepted a `Bearer` token, which the browser never held: the Next.js server
read the httpOnly session cookie and forwarded the token. That arrangement does not survive the
frontend losing its server.

## Decision

- **The session is relayed, not reissued.** The API sets two httpOnly cookies holding Supabase's own
  access token and refresh token, and verifies the access token with the existing JWKS code in
  `backend/src/auth/verify.ts`. Supabase stays the identity provider, so revoking a session from the
  account side keeps working and the API needs no new signing secret.
- The cookies are **host-only** (no `Domain` attribute), `httpOnly`, `Secure` in production,
  `SameSite=Lax`, and scoped to `/`. The refresh token is rotated by Supabase, so the API rewrites
  the cookies whenever it refreshes.
- **`requireAuth` accepts either** a `Bearer` token or the session cookie. Bearer-authenticated
  callers (the Telegram bot, a future native client) are unaffected by the cookie rules.
- **A cookie-authenticated request must carry an `Origin` header on the allowlist.** A stolen cookie
  replayed by a script carries no `Origin` and is rejected. This is the defence that matters now
  that the browser talks to the API cross-origin.
- **The auth endpoints mint sessions**, so a state-changing call to them must also come from an
  allowlisted origin. That closes login CSRF: an attacker's page cannot sign the victim into the
  attacker's account. Bearer-authenticated callers are exempt.
- **A password recovery is isolated.** A recovery confirmation sets its own httpOnly cookie
  carrying the recovery session's tokens and a 30-minute logical expiry, and clears the normal
  session. While that cookie is present the rest of the API answers `403 password reset required`.
  Saving a new password promotes the recovery session to the normal session and revokes the others.
- **The CORS response allows credentials and caches the preflight.** Without
  `Access-Control-Allow-Credentials: true` the browser silently drops the session cookie on a
  cross-origin call, and without `Access-Control-Max-Age` every request pays for a preflight.
- **The public auth operations use the Supabase anon key**, not the service role key, so Supabase's
  own abuse protection applies on top of the API's own rate limiter. The service role key stays
  reserved for administrative work.
- The API now needs `SUPABASE_ANON_KEY`.

## Considered Options

- **Backend-minted session tokens**: Rejected — revoking a session anywhere other than the API
  would not revoke it, which needs a signing secret and a revocation story the API does not need
  yet.
- **A server-side session table**: Rejected — it adds a migration and a store for no gain over
  relaying Supabase's own tokens, and the browser already holds them in an httpOnly cookie.
- **`SameSite=None; Secure`**: Rejected — it would be needed only if the frontend and the API end
  up on different registrable domains, and it removes the browser-level CSRF protection that
  `Lax` provides. Both services staying on one registrable domain keeps `Lax` sufficient.
- **Hono's `csrf()` middleware**: Rejected — it only guards form-encoded request bodies, which this
  JSON-only API never accepts. CSRF is prevented structurally instead: the API only accepts JSON
  bodies (a cross-site form post cannot set `application/json` without a preflight), the CORS
  allowlist gates that preflight, the cookie is `SameSite=Lax`, and cookie-authenticated requests
  must carry an allowlisted `Origin`.
- **Proxying `/api/*` through a static-site rewrite**: Rejected — it would make the API call
  same-origin and remove the need for the CORS and `Origin` rules, but it makes the session depend
  on the hosting platform's rewrite forwarding cookies and `Set-Cookie` correctly. The direct
  model is explicit and does not rely on that.

## Consequences

- The frontend stops talking to Supabase entirely: it holds no Supabase SDK and no
  `NEXT_PUBLIC_SUPABASE_*` variable. It becomes a client of the API (ADR 0017).
- The API gains `/api/auth/signin`, `/signup`, `/resend`, `/recovery`, `/confirm`, `/reset`,
  `/signout` and `/session`. The first seven are reachable without a session; `/session` is behind
  the normal auth chain, so a signed-out caller gets `401`.
- The browser must send credentials on cross-origin API calls.
- Both services must stay on one registrable domain, or the session cookie becomes cross-site and
  browsers block it.
- The API's `onError` now returns an `HTTPException`'s own status instead of flattening every
  error to `500`.
