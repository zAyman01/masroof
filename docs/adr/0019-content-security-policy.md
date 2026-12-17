# 0019. A Build-Time Content-Security-Policy on the Static Site

Status: accepted

## Context

The frontend is a static export (ADR 0017), served from a CDN with no server behind it. The
December 2026 audit found that the repository contained no Content-Security-Policy at all.

The obvious response was to write the policy by hand into `render.yaml`, next to the other
response headers. That does not work here, and the reason is specific:

- **The hash of an inline script changes with every build.** Next.js inlines the React payload and
  a chunk map into each exported page. A policy written by hand would be wrong after the next
  deploy, and the failure mode is silent and severe: one stale hash and the page renders as an
  empty shell.
- **A policy with `'unsafe-inline'` does not do the job.** It is the default that makes a CSP
  decorative. A policy that allows inline scripts does not block an injected script.
- **A nonce is not available.** A nonce has to be fresh per response, and there is no server to
  mint one.
- **The policy cannot live in a header.** A header policy and a meta policy are both enforced and
  the stricter wins, so a header policy without the right hashes would block the app's own
  scripts.

## Decision

- The policy is written into each exported page at build time, by
  `frontend/scripts/inject-csp.mjs`.
- The script hashes the inline scripts **that page actually contains** and writes the policy into
  that page. The hashes are therefore always correct, and there is nothing to maintain: a build
  produces a policy that matches it.
- `script-src` carries `'self'` and the page's own hashes, and **no `'unsafe-inline'`**. An
  injected inline script does not run.
- `style-src` keeps `'unsafe-inline'`, because the app styles elements with inline style
  attributes. That is a real relaxation and it is deliberate: style injection is far less
  dangerous than script injection, and removing it would mean replacing every inline style.
- `img-src` allows `https://*.supabase.co`, because receipt evidence is served from signed Supabase
  Storage URLs.
- `connect-src` allows the configured API origin. The script reads the same `.env` the build reads,
  so the policy and the bundle always agree.
- `frame-ancestors` is not in the policy: a meta policy cannot carry it, and the browser logs an
  error for it. Framing is stopped by `X-Frame-Options: DENY` in `render.yaml` instead.
- `render.yaml` remains the single source of truth for the response headers. The
  `headers()` block in `next.config.ts` was removed, because a static export drops it and Next.js
  warns about it.
- The policy is verified, not assumed. `frontend/scripts/verify-csp.mjs` opens the built site in
  Chrome and checks three things: the page loads with no violation, the page's own inline scripts
  run, and an inline script that is not in the hash list is blocked. It runs in CI.

## Considered Options

- **A hand-written policy in `render.yaml`**: rejected. The hashes would be stale after the next
  build, and a stale hash takes the whole page down.
- **`'unsafe-inline'`**: rejected. It would make the policy decorative.
- **A nonce**: rejected. There is no server to mint one, and the app is a static export.
- **Moving the inline scripts to files**: partially adopted. The three hand-written bootstrap
  scripts could be externalised, but Next.js's own inlined payload cannot be, so the hashes are
  needed either way. Externalising them would have changed the boot path for no gain in
  protection.
- **A strict-dynamic policy with hashes**: deferred. It buys little here, because the app has no
  third-party scripts and the policy is already narrow.

## Consequences

- The build produces the policy, so the policy cannot drift from the build.
- The page carries a few hundred bytes of extra markup per page, and the hashes are recomputed on
  every build.
- `connect-src` has to name the API origin. A deployment that changes the API origin has to
  rebuild, which it would anyway.
- The verification script needs a browser. Chrome is available on the CI runner, so the check runs
  on every pull request rather than only when someone remembers to run it.
- The API sends its own policy, separate from this one: it answers JSON and never renders a
  document, so it can afford `default-src 'none'`.
