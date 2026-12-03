# 0010. Public Demo Account on Login

Status: accepted

## Context

`/login` uses email + password sign-in (`signInWithPassword`) without self-signup so accounts stay provisioned out-of-band, and judges scanning the pitch deck QR code need immediate zero-friction access to a full multi-year demo **Ledger**.

## Decision

- Keep email + password sign-in without self-signup.
- Provision one dedicated seeded **Demo Account** (`demo@masroof.app` / `123456789`, separate from personal and presenter accounts) spanning 2022–2026.
- Surface *only* that **Demo Account** on `/login` with its credentials and a one-tap sign-in button. Never display or hint at any other account's email.

## Considered Options

- **ADR 0001 (hidden uniform initial password on `/login`)**: Dropped because judges scanning a QR code during a live pitch need visible demo credentials and one-tap access without out-of-band setup.
- **Self-service signup with empty onboarding**: Rejected because a blank ledger hides Pattern Coach findings and multi-year history.

## Consequences

- Multiple judges share one live **User Profile** and **Ledger** concurrently via independent Supabase JWT sessions.
- The **Demo Account** can be wiped and re-seeded cleanly before demos via `pnpm --filter masroof-backend db:seed-demo -- --reset`.
