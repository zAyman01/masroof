# Preference-based bilingual routing and unified language state

## Context

Masroof supports Egyptian Arabic (`rtl`) and English (`ltr`) across both public pages (`/`, `/login`, `/offline`) and the signed-in app (`/dashboard`, `/ask`, `/ledger`, `/goals`, `/insights`, `/setup`). Keeping single URLs avoids duplicating route trees, breaking **Sign-In** redirects, or splitting PWA routes.

## Decision

- **Single-URL preference routing**: All routes stay at a single path (`/`, `/dashboard`, `/setup`, etc.) and resolve language and writing direction (`rtl` / `ltr`) in `RootLayout` and server pages via `resolveLang()`.
- **Synchronized cookie and User Profile**: When signed in with a **User Profile**, toggling language on `/` (`/lang?to=ar|en`) persists to both the `masroof-lang` cookie and `PATCH /api/settings/language`; changing language in Settings (`/setup`) updates both as well.
- **Immediate language switch in Settings**: Clicking a language option in Settings when a **User Profile** exists immediately calls `PATCH /api/settings/language`, syncs `masroof-lang`, and reloads `/setup` in place so `<html lang dir>`, layout direction, and copy switch immediately without requiring the full settings form to be submitted.

## Consequences

- **Sign-Out / unauthenticated views** continue using `masroof-lang` without backend calls.
- Because `RootLayout` owns `<html lang dir>`, changing language requires a full document reload (`window.location.assign`) rather than a client-side `router.push` so direction, motion context, and cached routes stay consistent.
