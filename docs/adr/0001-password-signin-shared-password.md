# 0001. Email and Password Sign-In with Uniform Initial Password

Status: accepted

## Context

Sign-in previously used passwordless magic-link emails (`signInWithOtp`) with automatic account creation. For local demos and testing, waiting on magic-link emails adds friction, while we want to keep the existing `/login` visual layout minimal without exposing credentials or a sign-up flow in the UI.

## Decision

Replace magic-link sign-in on `/login` with email and password authentication (`signInWithPassword`), disable self-signup on `/login`, and set a uniform initial password (`123456789`) on all existing **Auth Account** records without displaying or hinting at it in the UI. Keep `/auth/confirm` as a harmless fallback for any existing links, and allow signed-in users to visit `/` without redirecting back to `/dashboard`.

## Consequences

- Existing users can sign in immediately with their email and `123456789` via a standard masked password field.
- New **Auth Account** records must be provisioned out-of-band (e.g., via Supabase Admin API or dashboard) rather than self-registering on `/login`.
- Before public production launch, per-user passwords, self-service password reset, and/or sign-up will need to be introduced.
