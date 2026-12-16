# 0017. Static Frontend with an API-Owned Session

Status: accepted

## Context

Masroof's frontend was a Next.js App Router application with a server: `src/proxy.ts` refreshed the
Supabase session and rewrote `/api/*` to the API with the user's Bearer token, `src/lib/auth-actions.ts`
exposed sign-in, sign-up and recovery as Server Actions, two Route Handlers handled sign-out and the
language switch, and the pages under `(app)` fetched their data on the server through
`lib/backend.ts`.

That arrangement is the reason the frontend could not be a static site. Next.js 16 does not support
Proxy, Server Actions, request-dependent Route Handlers, `cookies()`, `headers()` or dynamic routes
without `generateStaticParams` in a static export, so every one of those had to move. The API already
owns the identity (ADR 0016), which made the move possible: the browser can hold the API's session
cookie and call the API directly.

## Decision

- **The frontend is a static export.** `next.config.ts` sets `output: "export"` and the build emits
  `out/`. It is published as a Render Static Site, served from the CDN.
- **The API owns every dynamic concern.** The API hosts the auth endpoints, the session cookie, the
  data, the rate limits and the AI calls. The frontend keeps no server-side code at all: `proxy.ts`,
  the Server Actions, the Route Handlers, `lib/backend.ts`, `lib/profile.ts` and the Supabase client
  are gone.
- **The browser calls the API directly**, at `NEXT_PUBLIC_API_URL`, with `credentials: "include"`.
  That value is a build-time variable because it is inlined into the bundle.
- **Reads go through RTK Query** (`@reduxjs/toolkit/query`) on a Redux Toolkit store, so the cache,
  the deduplication and the invalidation are shared by every page. Writes invalidate the tags they
  affect instead of asking a server to re-render the page.
- **The strings live in `src/locales/ar.json` and `src/locales/en.json`**, one file per language, and
  the active language is a Redux slice. The Arabic file is the source of truth for the key set: the
  `Dict` type is derived from it, so a missing English key is a compile error.
- **The language is resolved on the client.** The static HTML bakes Arabic in, an inline script
  applies the `masroof-lang` cookie before the first paint, and the signed-in user's profile language
  corrects it once the profile arrives. The cost is one Arabic/English flip on the first load after
  signing in.
- **The ledger's dynamic routes are prerendered for a bounded window** (2023-2028, 72 month pages and
  6 year pages) through `generateStaticParams`, with `dynamicParams = false`. Widening the window is a
  one-line change.
- **The frontend no longer depends on Supabase.** `@supabase/ssr`, `@supabase/supabase-js` and the
  unused `swr` dependency are removed, and the frontend needs no `NEXT_PUBLIC_SUPABASE_*` variable.

## Considered Options

- **Keeping the frontend a web service**: Rejected — it is the arrangement this change replaces. It
  works, but it means a Node process that sleeps on the free tier and no CDN in front of the app.
- **Proxying `/api/*` through a static-site rewrite**: Rejected — it would make the API call
  same-origin and remove the need for the CORS and Origin rules, but it makes the session depend on
  the hosting platform's rewrite forwarding cookies and `Set-Cookie` correctly.
- **Keeping the language on the server**: Not possible — a static export has no server to ask.

## Consequences

- `next.config.ts`'s `headers()` no longer applies: a static export drops custom headers. The
  security headers have to be configured on the static site itself.
- The metadata is baked at build time, so it is the Arabic copy. The interface language still
  switches at runtime.
- `useSearchParams` needs a Suspense boundary in a prerendered route, so the pages that read query
  parameters (`/ask`, `/channels`, `/login`, `/signup`, `/forgot-password`, `/auth/confirm`) wrap
  their content in one.
- A client component page cannot export `generateStaticParams`, so the two dynamic ledger routes are
  a server page that exports it and a client child that renders the content.
- `manifest.ts` needs `export const dynamic = "force-static"` to be exported.
- The API's `Access-Control-Allow-Credentials` and the allowlisted-Origin rule are now load-bearing:
  the browser sends the session cookie on cross-origin calls.
- The frontend's service type changes from a web service to a static site. The API stays a web
  service, and both must live on one registrable domain for the cookie to stay same-site.
