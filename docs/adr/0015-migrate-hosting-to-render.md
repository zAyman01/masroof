# 0015. Migrate Hosting from Vercel and Railway to Render

Status: accepted, superseded in part by ADR 0017 and by the Render Blueprint

> Superseded in part. Two things in this record are no longer true:
> - *"`render.yaml` Blueprint: rejected for now"* - a Blueprint is now committed, and
>   `render.yaml` is the source of truth for both services.
> - *"Both services are Web Services on the native Node runtime"* - `masroof-web` is now a Static
>   Site, as ADR 0017 describes.
>
> The migration itself, the pinned `NODE_VERSION`, the mandatory `APP_ORIGIN` and the webhook-not-
> polling decision all still stand.

## Context

Masroof is a single pnpm workspace holding two deployable apps: `backend/` (a Hono API on `@hono/node-server`) and `frontend/` (a Next.js 16 App Router app). Until now the frontend ran on Vercel and the API on Railway. Both are being replaced by a single Render workspace, so the two services have to be deployed from one repository with one toolchain.

The frontend is not a static bundle. It authenticates with server-side Supabase Auth: `src/proxy.ts` refreshes the session and rewrites `/api/*` to the API with the user's Bearer token, `src/lib/auth-actions.ts` exposes sign-in/sign-up/recovery as Server Actions, `src/app/auth/signout/route.ts` and `src/app/lang/route.ts` are Route Handlers, and `src/lib/lang.ts` resolves the Arabic/English locale from cookies and headers. Render's Static Site is a CDN for pre-built files with no Node process behind it, and Next.js 16's static export does not support Proxy, Server Actions, request-dependent Route Handlers, `cookies()`, `headers()`, or dynamic routes without `generateStaticParams`. A static export would therefore mean rewriting the whole authentication model, not flipping a config flag.

## Decision

- Host both apps on Render as **Web Services** on the **native Node runtime**, not Docker and not a Static Site. `masroof-api` is rooted at `backend/`, `masroof-web` at `frontend/`.
- Keep the pnpm workspace intact: each service runs `pnpm install --frozen-lockfile` from the workspace root and drives its app with `pnpm --filter <app> ...`, so the `@masroof/domain` workspace package resolves for both.
- Scope auto-deploys with **build filters** (`backend/**` / `frontend/**` plus `packages/domain/**` and the lockfiles) rather than relying on the root directory alone, because a change to the shared domain package must rebuild both services.
- Pin `NODE_VERSION=22.22.0` on both services, matching CI and `Dockerfile.backend`, rather than Render's moving default.
- Treat `APP_ORIGIN` as **mandatory in production**. There is no platform-injected origin fallback any more, so `appOrigin()` throws in production instead of silently defaulting. `APP_ORIGIN`, `FRONTEND_ORIGINS`, `BACKEND_ORIGIN` and the Supabase redirect URLs all have to point at the same frontend origin.
- Run the Telegram bot in **webhook mode**, never long-polling, because a Free web service that sleeps also stops polling.
- Run Prisma migrations **manually** (`pnpm --filter masroof-backend exec prisma migrate deploy`) rather than from a pre-deploy command, because pre-deploy commands are a paid-plan feature.
- Configure services from the Render Dashboard rather than committing a `render.yaml` Blueprint, so the Blueprint sync cannot overwrite the settings of already-created services.

## Considered Options

- **Render Static Site for the frontend**: Rejected for now — it cannot run `proxy.ts`, the Server Actions, the Route Handlers or the dynamic `/ledger/[year]/[month]` route. A Static Site remains the target once the authentication layer is moved into the API and the frontend becomes a client-rendered bundle; that rewrite is tracked separately and lands as its own change.
- **Docker runtime**: Rejected — `Dockerfile.backend` covers only the API, there is no frontend image, and a Docker build cannot read files outside its context, which would break the `@masroof/domain` workspace dependency the frontend compiles from source.
- **A `render.yaml` Blueprint**: Rejected for now — connecting a Blueprint to services that already exist makes Render reconcile them against the file. Worth revisiting if the service set becomes large enough to need versioning.
- **Paid compute plans**: Deferred — both services start on Free and are upgraded only if the limits below actually bite.

## Consequences

- **Free web services share one 750-instance-hour budget per workspace per month.** Two services that both stay awake can exhaust it, and Render then suspends all of them until the month resets. Spun-down services consume nothing, so the budget is only a problem while both are hot.
- **Free web services cannot receive private network traffic.** The API is reached over its public `onrender.com` URL, so `BACKEND_ORIGIN` is a public URL and the API stays internet-reachable.
- **Free web services cannot run one-off jobs or accept SSH sessions**, so migrations are run from a developer machine and shell debugging happens through the dashboard logs and the Render CLI.
- **Free web services have no edge caching** and spin down after 15 idle minutes, taking roughly a minute to wake. The frontend's `experimental.proxyTimeout` of 120 s covers the API's cold start during the first request after a sleep.
- **Render may suspend a Free web service that generates unusually high outbound traffic** — including calls to an external database or third-party AI APIs. The API talks to Supabase, OpenRouter and Groq on every request, so sustained demo traffic is the most likely way to hit this limit.
- **The API and the frontend must stay on one registrable domain.** `*.onrender.com` counts as one, and a future custom domain must host both (for example `app.` and `api.`) — otherwise the session cookie becomes cross-site and browsers block it.
