<div align="center">
  <a href="frontend/public/brand/mark.svg">
    <img src="frontend/public/brand/mark.svg" width="64" height="64" alt="Masroof Folio & Note mark" />
  </a>

  <h1>Masroof · مصروف</h1>

  <p>
    <strong>Know what you can spend today, through to payday.</strong><br />
    Voice-first pay-cycle ledger for salaried employees in Egypt, built for the Orange Egypt <em>Build with AI</em> hackathon.
  </p>

  <p>
    <a href="#capabilities">Capabilities</a> &middot;
    <a href="#architecture-and-trust">Architecture &amp; Trust</a> &middot;
    <a href="#tech-stack">Tech Stack</a> &middot;
    <a href="#quick-start">Quick Start</a> &middot;
    <a href="#docs">Docs</a>
  </p>
</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-night.svg" />
  <img src="docs/assets/hero-day.svg" width="100%" alt="Masroof Daftar ledger hero spread" />
</picture>

<br />

> **What Masroof refuses to do**
> 1. **Never touches your bank.** It only knows what you say, type, or confirm.
> 2. **Never saves on its own.** Every Draft and Proposed Action waits for your Confirm, with Undo after save.
> 3. **Never lets AI do the math.** Models handle Egyptian Arabic and English; pure code in `@masroof/domain` calculates every number in integer piasters.

### Authentication

Masroof runs its own email + password auth in the API (`backend/src/auth/`), with the browser holding httpOnly session cookies:
- **Sign-Up** (`/signup`): creates an **Auth Account** (10–128 characters, with a weak/medium/strong meter shared with the API through `@masroof/domain`) and sends a branded Arabic/English confirmation email through Resend before `/setup` onboarding.
- **Sign-In** (`/login`): authenticates existing accounts with inline confirmation-resend if unconfirmed.
- **Password Recovery** (`/forgot-password` → `/reset-password`): isolates the active **Recovery Session** from `/api/*`, fails closed on expiry, and revokes every session before signing the user in fresh.
- **Scanner-safe confirmation** (`/auth/confirm`): consumes single-use `token_hash` links only on explicit user action so email security scanners cannot burn them.
- **Sessions**: 15-minute HS256 access tokens plus rotating 30-day refresh tokens (90-day absolute cap) with reuse detection; passwords are hashed with argon2id.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/divider-night.svg" />
  <img src="docs/assets/divider-day.svg" width="100%" alt="" />
</picture>

## Capabilities

Masroof models a traditional Egyptian household account book (**Daftar · دفتر قديم**) across the web app and Telegram, keeping every calculation deterministic.

| Capability | How it works |
|---|---|
| **Voice & text capture** | Speak in Egyptian Arabic (`"دفعت 50 لأوبر و200 لبقالة"`) or English on `/ask` or in a linked private Telegram chat. Audio is transcribed by Groq Whisper (`whisper-large-v3-turbo`), parsed into editable **Draft** cards, and saved idempotently by `batchId` only when confirmed (including replying `"yes"` or `"ok"` to an open card), with Undo after save. |
| **Pay-cycle Safe-to-Spend** | Budgets anchor to the payday on your **User Profile**, not calendar months. Subtracts **Fixed Commitments** and goal contributions from income, divides by remaining days in the **Pay Cycle**, and powers deterministic *"Can I afford this?"* checks. |
| **Installments Daftar** | A standalone bilingual Daftar (`/daftar`) for finite purchase and loan plans: each plan reserves only the unpaid dues in the applicable **Pay Cycle** (overdue carried forward, a payday due in the new cycle), records full payments as linked **Ledger** expenses with Confirm, preview and immediate Undo, and keeps linked payments out of Fixed Costs and ordinary deductions so an obligation reduces spending room once. Plans stay separate from Fixed Costs, which remain in `/channels`. |
| **Spending Channels** | Optionally tag income and expenses by provider-agnostic kind (Cash, Spending, Savings, `Payroll Visa`, custom **Other** kinds); choose **Income Receiving Channel**; configure **Income Split** percentage/flat **Recurring Channel Split** during onboarding or later in `/channels` → Manage; use `/channels` for **Channel Tree**, transfers, channel and fixed-cost management, Confirm, and currently-unassigned income recovery; view per-**Pay Cycle** remaining; reject operations that would make a channel negative; retain totals and **Safe-to-Spend** unchanged. Conditional **Spending Channel Summary** card on home with channel + metric filters. |
| **Daftar dashboard & ledger** | Breaks spending across 16 seeded categories (fixed vs. variable, essential vs. non-essential) with Recharts visualizations (`DailySpendChart`, `SpendVsIncomeChart`, `CategoryBarsChart`, `CycleBarsChart`) and a calendar-grouped ledger (`/ledger/[year]/[month]`) with scoped search. |
| **Pattern Coach (7 detectors)** | Pure functions in `@masroof/domain` (`runDetectors`) scan multi-cycle history for `FixedDrift`, `PriceIncrease`, `PaydayFrontLoading`, `CommitmentRatio`, `SmallPurchaseCluster`, `CategoryTrend`, and `BurnRate`. Each **Finding** cites stored records and supports `accept`, `dismiss`, `snooze`, and `not_helpful`. |
| **Grounded assistant & actions** | OpenRouter fallback chain backed by 12 read/parse tools (`parse_entries`, `safe_to_spend`, `afford_check`, `goal_plan`, `detect_recurring`, `get_findings`, `month_summary`, `category_total`, `compare_periods`, `search_records`, `list_goals`, `get_settings_overview`) and 10 proposal tools covering 11 **Proposed Action** kinds across goals, **Fixed Commitments**, targets, profile settings, entry edits/undos, and findings. |
| **Telegram parity** | A single bot supports one-to-one **Channel Links** via single-use `/start` deep links from `/settings`. Both web and Telegram route confirmed **Proposed Actions** through [`services/actions.ts`](backend/src/services/actions.ts). |
| **Private Receipt vault** | Attach up to 3 **Receipt** images (`JPEG`, `PNG`, `WEBP`, `HEIC`, `HEIF`, up to 10 MB each; PDFs rejected) per message on web or Telegram. Stored privately in Supabase Storage (`bill-evidence`) with 10-minute signed URLs; never OCR'd, parsed, or sent to any model. |
| **Bilingual Daftar UI & PWA** | Arabic RTL and English LTR using `Alexandria` and self-hosted `Playpen Sans Arabic`, Day school-notebook and Night gel-ink themes with View Transitions circular reveal, Framer Motion page turns, custom SVG pen cursors with ink-burst clicks, and an offline-shell PWA (`sw.js`, never caches `/api/*`). |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/divider-night.svg" />
  <img src="docs/assets/divider-day.svg" width="100%" alt="" />
</picture>

## Architecture and Trust

```mermaid
flowchart TB
  subgraph Surfaces["User Surfaces"]
    direction LR
    Web["Next.js 16 App + PWA"]
    TG["Telegram Private Chat"]
  end

  subgraph Edge["Hono API · Auth, Guard & Speech"]
    direction LR
    Auth["Session JWT + Rate Limit"]
    Guard["3-Layer Input Guard"]
    Whisper["Groq Whisper"]
  end

  subgraph Core["Assistant & Deterministic Core"]
    direction LR
    Agent["OpenRouter Model Chain"]
    Domain["@masroof/domain (Piasters · 7 Detectors)"]
    Ground["Numeric Grounding"]
  end

  subgraph Storage["Confirm Gate & Persistence"]
    Confirm["Explicit User Confirm"]
    DB[("PostgreSQL / Prisma 7")]
    Vault[("Supabase Storage: bill-evidence")]
    Confirm -->|"Idempotent save"| DB
    Confirm -->|"Link receipts (no AI)"| Vault
  end

  Web -->|"httpOnly session cookie"| Auth
  TG -->|"Channel Link"| Guard
  Auth --> Guard
  Guard -->|"Audio"| Whisper --> Agent
  Guard -->|"Text"| Agent
  Agent -->|"12 Read/Parse Tools"| Domain
  Agent --> Ground
  Agent -->|"Drafts & 11 Proposed Actions"| Confirm
```

### Guardrails and Rate Limits

| Control | Implementation | Source |
|---|---|---|
| **3-layer Guard** | 1) Regex patterns catch explicit prompt injection (`detectInjection`). 2) Classifier model (`baidu/ernie-5.5-flash-preview:free`, 3s timeout, `0.7` confidence threshold) blocks off-topic turns. 3) System prompt enforces scope. Blocked turns return `blocked: true` with fixed copy and stay out of agent history. | [`guard.ts`](backend/src/ai/guard.ts), [`guard-patterns.ts`](backend/src/ai/guard-patterns.ts) |
| **Numeric grounding** | All money values are integer piasters in `@masroof/domain`. Post-processing rejects ungrounded numeric claims outside verified tool placeholders. | [`grounding.ts`](backend/src/ai/grounding.ts), [`money.ts`](packages/domain/src/money.ts) |
| **Read-only tool split** | Every retrieval/calculation tool is read-only; mutations require explicit confirmation of a **Draft** or **Proposed Action**. | [`tools.ts`](backend/src/ai/tools.ts), [`actions.ts`](backend/src/services/actions.ts) |
| **Evidence isolation** | `/api/evidence` accepts up to 3 images (`JPEG`/`PNG`/`WEBP`/`HEIC`/`HEIF`, max 10 MB), rejects PDFs, normalizes HEIC/HEIF via `sharp`, and serves 10-minute signed URLs. | [`storage.ts`](backend/src/storage.ts), [`evidence/handler.ts`](backend/src/routes/evidence/handler.ts) |
| **Rate limits** | Tracked in PostgreSQL (`usage_counters`) with `Africa/Cairo` midnight resets: Agent `60/min · 500/day`, Parse text `30/min · 200/day`, Parse audio `30/min · 150/day`, Entries `60/min · 500/day`, Evidence `20/min · 150/day`, Global AI IP `120/min`. | [`rate-limit.ts`](backend/src/rate-limit.ts) |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/divider-night.svg" />
  <img src="docs/assets/divider-day.svg" width="100%" alt="" />
</picture>

## Tech Stack

| Layer | Technologies & Verified Versions | Role |
|---|---|---|
| **Frontend** | Next.js `16.4.6` (App Router), React `19.3.0`, TypeScript `5`, Tailwind CSS `4.3.3`, shadcn/ui (`@base-ui/react`), `lucide-react` | Bilingual `(marketing)` & `(app)` routes, static export, PWA shell |
| **Motion & Charts** | `motion` `14.14.0` (`LazyMotion`), React `<ViewTransition>`, `recharts` `3.8.0`, `lenis` `1.3.30`, `sonner` `2.0.8` | Page-turn navigation, circular theme reveal, Daftar charts, `sharp` brand asset pipeline |
| **Shared Domain** | `@masroof/domain` (workspace package, pure TypeScript) | Integer-piaster math, **Pay Cycle** logic, **Safe-to-Spend** formulas, 7 **Pattern Coach** detectors |
| **Backend API** | Node.js `22.9+`, Hono `4.13.23`, `@hono/node-server`, `zod` `4.6.7`, `jose` `6.2.18`, `@node-rs/argon2` `2.2.2`, `resend` `6.47.0`, `sharp` `0.35.6` | REST routes, HS256 session JWTs, argon2id passwords, transactional auth email, 5 MB audio / 10 MB image body limits, rate limiting |
| **AI & Speech** | OpenRouter (`anthropic/claude-haiku-5.5` → `deepseek/deepseek-v4.1-flash` → `baidu/ernie-5.5-flash-preview:free`), Groq Whisper (`whisper-large-v3-turbo`) | Tool-calling assistant, NL parser, 3-layer **Guard**, Arabic/English transcription |
| **Data & Auth** | Prisma `7.10.1` (`@prisma/adapter-pg`, `pg`), PostgreSQL (Supabase), Supabase Storage | Multi-user **Ledger**, our own `AuthAccount` / `AuthSession` / `AuthToken` tables, `channel_links`, `usage_counters`, `transaction_evidence`, `bill-evidence` bucket |
| **Channels & QA** | Telegram Bot API (webhook + auto long-polling), Vitest `5.1.2`, ESLint `9`, `tsx`, `pnpm` `11.24.0` | Private-chat parity, unit/integration suites, agent & detector evals |

### Repository Layout

```text
masroof/
├── frontend/             Next.js 16.4 app, Daftar design tokens, PWA shell, brand asset generator
├── backend/              Hono API, Prisma 7 schema & migrations, OpenRouter/Whisper AI, Telegram bot, evals
├── packages/domain/      @masroof/domain — pure money, cycle, formula, series, and 7-detector logic
└── docs/                 ADR 0002–0023, APP_CONTEXT, PRD, SPEC, RESEARCH, ROADMAP, Daftar assets
```

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/divider-night.svg" />
  <img src="docs/assets/divider-day.svg" width="100%" alt="" />
</picture>

## Quick Start

**Prerequisites:** Node.js `22.9+`, pnpm `11+`, a Supabase project (PostgreSQL + Storage), a Resend API key (auth email), an OpenRouter API key, and a Groq API key.

### 1. Install dependencies

```bash
pnpm install
```

### 2. Configure environment files

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Minimum variables for the full local flow:
- `backend/.env`: `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET` (32+ characters), `RESEND_API_KEY` (auth emails), `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (receipt uploads), `OPENROUTER_API_KEY` (assistant and parsing), and `WHISPER_API_KEY` (voice).
- `frontend/.env`: `NEXT_PUBLIC_API_URL` (the API origin, default `http://127.0.0.1:3001`) and optional `NEXT_PUBLIC_APP_URL` (default `http://localhost:3000`). The frontend is a static site: every value is read at build time.

### 3. Set up the database

```bash
# Generate Prisma client
pnpm --filter masroof-backend db:generate

# Apply schema (db push for a fresh DB without migration history, plus migrate deploy)
pnpm --filter masroof-backend exec prisma db push
pnpm --filter masroof-backend db:migrate:deploy

# Optional: seed local development sample data
pnpm --filter masroof-backend db:seed
```

To attach a seeded sample **Ledger** to a local test login instead, sign up and confirm at `/signup`, stop at `/setup`, and run `pnpm --filter masroof-backend db:seed <your-auth-account-uuid>`.

### 4. Run backend and frontend

```bash
pnpm --filter masroof-backend dev   # http://localhost:3001
pnpm --filter masroof-frontend dev  # http://localhost:3000
```

Open `http://localhost:3000`, create an account on `/signup` (or sign in at `/login`), complete `/setup`, and start on `/ask`.

---

## Deploying to Render

Masroof deploys to Render as **one Web Service and one Static Site** built from this one repository: `masroof-api` (the Hono API, rooted at `backend/`) and `masroof-web` (the Next.js static export, rooted at `frontend/`). The frontend has no server: it is built to static files and published to Render's CDN, and the browser calls the API directly. See [ADR 0015](docs/adr/0015-migrate-hosting-to-render.md) for the hosting move and [ADR 0017](docs/adr/0017-static-frontend-api-owned-session.md) for the static frontend.

| | `masroof-api` (Web Service) | `masroof-web` (Static Site) |
|---|---|---|
| Root Directory | `backend` | `frontend` |
| Build Command | `pnpm install --frozen-lockfile && pnpm --filter masroof-backend db:generate` | `pnpm install --frozen-lockfile && pnpm --filter masroof-frontend build` |
| Start Command | `pnpm --filter masroof-backend start` | — (the build publishes `out/`) |
| Publish Directory | — | `./out` |
| Health Check Path | `/health` | — |
| Node version | `NODE_VERSION=22.22.0` | `NODE_VERSION=22.22.0` |

> Do **not** prefix the build command with `corepack enable`: Render's image already has pnpm on the
> PATH and `corepack enable` fails there with a read-only filesystem error.

Add a **Build Filter** to each service so it only rebuilds for its own changes. `packages/domain/**` must be included on **both** — it is the shared workspace package both apps compile from.

| Service | Included Paths |
|---|---|
| `masroof-api` | `backend/**`, `packages/domain/**`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `package.json` |
| `masroof-web` | `frontend/**`, `packages/domain/**`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `package.json` |

### Environment variables

Set these in the Render Dashboard, not in a committed file.

| Service | Variable | Required | Notes |
|---|---|---|---|
| `masroof-api` | `DATABASE_URL`, `DIRECT_URL` | yes | Supabase pooled / direct URLs. `DIRECT_URL` is only used by the Prisma CLI. |
| `masroof-api` | `JWT_SECRET` | yes | Signs the session access tokens. At least 32 characters. Server-side secret. |
| `masroof-api` | `RESEND_API_KEY` | yes | Sends confirmation and recovery emails. Optional: `EMAIL_FROM`, `EMAIL_REPLY_TO`. |
| `masroof-api` | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | yes | Storage only (receipts). `SUPABASE_SERVICE_ROLE_KEY` is a server-side secret. |
| `masroof-api` | `SUPABASE_STORAGE_BUCKET` | no | Defaults to `bill-evidence`. |
| `masroof-api` | `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `WHISPER_API_KEY` | yes | Model chain and speech. The API returns 503 without them. |
| `masroof-api` | `FRONTEND_ORIGINS` | yes | Comma-separated CORS allowlist, e.g. `https://masroof-ai.com`. |
| `masroof-api` | `APP_ORIGIN` | yes | The frontend origin, used in emailed links and Telegram replies. |
| `masroof-api` | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` | yes | Bot credentials. |
| `masroof-api` | `TELEGRAM_WEBHOOK_URL` | yes | e.g. `https://api.masroof-ai.com/telegram/webhook`. **Set this in production** — without it the API falls back to long-polling, which stops working when a Free instance sleeps. |
| `masroof-web` | `NEXT_PUBLIC_API_URL` | yes | The API origin the browser calls directly. Build-time: it is inlined into the bundle. |
| `masroof-web` | `NEXT_PUBLIC_APP_URL` | yes | Build-time. `metadataBase` and Open Graph image URLs. |

Also set `COREPACK_ENABLE_DOWNLOAD_PROMPT=0` on both services so the pinned `pnpm` version downloads without prompting.

### Two traps

- **Never set `NODE_ENV` yourself.** Render sets `NODE_ENV=production` at *runtime* only. If you also set it at build time, pnpm skips devDependencies, `tsx` and `prisma` disappear, and the API will not boot.
- **Free instances sleep.** The API spins down after 15 idle minutes and takes about a minute to wake. The static site is always up, so the first API call after a sleep is the slow one; the API's own health checks keep it warm while it is in use.

### Database migrations

Free web services have no pre-deploy command and cannot run one-off jobs, so apply migrations from a developer machine:

```bash
pnpm --filter masroof-backend exec prisma migrate deploy
```

### Auth email

The API sends auth emails through Resend from `Masroof <no-reply@send.masroof-ai.com>`, with replies routed to `support@masroof-ai.com`:

- Verify the `send.masroof-ai.com` sending domain in Resend.
- Route `support@masroof-ai.com` (Cloudflare Email Routing) to the inbox that reads it.
- `EMAIL_FROM` and `EMAIL_REPLY_TO` override the defaults if the addresses change.

### Custom domains

Both services share one registrable domain: `masroof-ai.com` serves the frontend (the apex; `www` redirects to it) and `api.masroof-ai.com` serves the API. The session cookie is host-only on the API origin and `SameSite=Lax` relies on the two being same-site. If one of them moves to a different registrable domain, the cookie becomes cross-site and browsers block it, which breaks sign-in in production.

---

<details>
<summary><strong>Environment Variables Reference (<code>backend/.env</code> and <code>frontend/.env</code>)</strong></summary>

#### `backend/.env`

| Variable | Needed for | Notes |
|---|---|---|
| `DATABASE_URL` | Required | Pooled (transaction) PostgreSQL/Supabase URL used at runtime. |
| `DIRECT_URL` | Required (migrations) | Direct/session URL used by Prisma CLI (`backend/prisma7.config.ts`). |
| `SUPABASE_URL` | Required | Project URL used for Storage (receipt evidence). |
| `JWT_SECRET` | Required | Signs the 15-minute session access tokens; at least 32 characters. Server-side secret. |
| `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO` | Auth email | Required to send confirmation and recovery links. From/reply-to default to the production addresses. |
| `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` | **Receipt** **Evidence** | Server-side secret only. Bucket defaults to `bill-evidence`. |
| `OPENROUTER_API_KEY` | Parse & assistant | Without it `/api/parse` and `/api/agent` return HTTP 503. Optional: `OPENROUTER_MODELS`, `GUARD_MODEL`, `OPENROUTER_BASE_URL`, `OPENROUTER_APP_URL`, `OPENROUTER_APP_NAME`. |
| `WHISPER_API_KEY`, `WHISPER_BASE_URL`, `WHISPER_MODEL` | Voice transcription | Uses Groq (`https://api.groq.com/openai/v1`, `whisper-large-v3-turbo`) by default; without `WHISPER_API_KEY` voice routes return HTTP 503. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_USERNAME` | Telegram **Channel Link** | Bot credentials from `@BotFather`; omit `TELEGRAM_WEBHOOK_URL` to use automatic long-polling (`TELEGRAM_POLLING=0` disables it). |
| `APP_ORIGIN`, `PORT`, `FRONTEND_ORIGINS` | Server & links | `PORT` defaults to `3001`, `FRONTEND_ORIGINS` defaults to `http://localhost:3000`. `APP_ORIGIN` is used in emailed links and Telegram `/settings` replies. |

#### `frontend/.env`

| Variable | Needed for | Notes |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | Required | The API origin the browser calls directly (e.g. `https://api.masroof-ai.com`). Build-time: it is inlined into the bundle. Must be on the same registrable domain as the frontend, or the session cookie becomes cross-site and browsers block it. |
| `NEXT_PUBLIC_APP_URL` | Optional | Public app URL used by `metadataBase` and Open Graph images. Defaults to `http://localhost:3000` in development. |

> Never commit `.env` or `.env.local` files; they are gitignored.

</details>

<details>
<summary><strong>Supabase Storage Bucket &amp; Telegram Bot Setup</strong></summary>

#### Private `bill-evidence` Storage Bucket
Create the private bucket for **Receipt** photos (matching `backend/src/storage.ts`, which accepts images only — no PDFs):

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'bill-evidence',
  'bill-evidence',
  false,
  10485760,
  array['image/jpeg','image/png','image/webp','image/heic','image/heif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
```

#### Telegram Channel Link
- Set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, and `TELEGRAM_WEBHOOK_SECRET` in `backend/.env`.
- In local development (when `TELEGRAM_WEBHOOK_URL` is unset), the backend starts long-polling automatically unless `TELEGRAM_POLLING=0`.
- For production webhooks, set `TELEGRAM_WEBHOOK_URL` and run `pnpm --filter masroof-backend telegram:webhook`.
- Users connect a 1-to-1 **Channel Link** from `/settings` via a single-use `t.me/<bot>?start=<code>` deep link.

</details>

<details>
<summary><strong>Workspace Commands &amp; Evals</strong></summary>

| Command | What it does |
|---|---|
| `pnpm install` | Install all workspace dependencies |
| `pnpm dev` | Run workspace dev servers in parallel |
| `pnpm --filter masroof-backend dev` | Start Hono backend dev server (`tsx watch`, port `3001`) |
| `pnpm --filter masroof-frontend dev` | Start Next.js frontend dev server (port `3000`) |
| `pnpm --filter masroof-backend db:generate` | Generate Prisma 7 client |
| `pnpm --filter masroof-backend exec prisma db push` | Push Prisma schema without creating migrations |
| `pnpm --filter masroof-backend db:migrate:deploy` | Apply committed Prisma migrations |
| `pnpm --filter masroof-backend db:seed` | Seed local sample ledger (optionally pass `<auth-account-uuid>`) |
| `pnpm --filter masroof-backend db:studio` | Open Prisma Studio |
| `pnpm --filter masroof-backend typecheck` | Generate Prisma client + TypeScript check |
| `pnpm --filter masroof-backend test` | Run backend Vitest suite |
| `pnpm --filter masroof-frontend typecheck` | Run `next typegen` + TypeScript check |
| `pnpm --filter masroof-frontend test` | Run frontend Vitest suite |
| `pnpm --filter masroof-frontend build` | Build production Next.js bundle |
| `pnpm --filter @masroof/domain test` | Run pure domain formula & detector tests |
| `pnpm --filter masroof-backend eval:detectors` | Score **Pattern Coach** detector precision/recall |
| `pnpm --filter masroof-backend eval` | Run agent evaluation suite (requires `OPENROUTER_API_KEY`) |
| `node frontend/scripts/build-icons.mjs` | Regenerate `icon.svg`, `favicon.ico`, PWA icons, HD marks, and OG cards |

</details>

<details>
<summary><strong>Daftar Design Tokens &amp; Brand Assets</strong></summary>

Brand mark geometry is defined by [ADR 0008](docs/adr/0008-simplified-brand-mark.md) and built via [`build-icons.mjs`](frontend/scripts/build-icons.mjs). Live UI tokens live in [`globals.css`](frontend/src/app/globals.css):

| Token | Day (School Notebook) | Night (Black-Paper Gel Ink) | Role |
|---|---|---|---|
| `--desk` | `#d9d7d0` | `#0d0c0b` | Desk backdrop behind pages |
| `--paper` | `#fcfbf8` | `#1a1917` | Primary sheet surface |
| `--paper-2` | `#f1f0eb` | `#23221f` | Raised slips & sidebar |
| `--rule` | `#c6d1e1` | `#34322d` | Horizontal notebook lines & borders |
| `--margin` | `#b0353a` | `#e8998b` | Vertical margin line & destructive accents |
| `--ink` | `#1d2128` | `#ede7da` | Primary ink & foreground |
| `--green` | `#0d6150` | `#8fd3b0` | Nile green ink & primary action |
| `--cover` | `#0f4f44` | `#123b33` | Folio cover & primary brand fill |
| `--foil` | `#c8b77e` | `#c9b77c` | Gold clasp & foil accents |
| `--stamp` | `#a3324a` | `#f0a5b4` | Rubber stamp & overspend mark |

</details>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/divider-night.svg" />
  <img src="docs/assets/divider-day.svg" width="100%" alt="" />
</picture>

## Docs

| Document | Contents |
|---|---|
| [GLOSSARY.md](GLOSSARY.md) | Canonical domain language (**Auth Account**, **User Profile**, **Sign-In**, **Sign-Up**, **Password Recovery**, **Ledger**, **Pay Cycle**, **Safe-to-Spend**, **Draft**, **Proposed Action**, **Pattern Coach**, **Finding**, **Evidence**, **Guard**, **Channel Link**) |
| [docs/APP_CONTEXT.md](docs/APP_CONTEXT.md) | Core user flows, AI model chain, guardrails, and storage behavior |
| [docs/PRD.md](docs/PRD.md) | Problem statement, target personas, product scope, and non-goals |
| [docs/SPEC.md](docs/SPEC.md) | Original product, data, and AI specification (with update notes) |
| [docs/RESEARCH.md](docs/RESEARCH.md) | Sourced Egyptian market & API pricing research |
| [docs/ROADMAP-platform.md](docs/ROADMAP-platform.md) | Multi-user auth, Telegram channel, scheduler, and PWA phases |
| [docs/adr/](docs/adr) | Architecture Decision Records (`0002`–`0023`: bilingual routing, Daftar calendar ledger, OpenRouter chain, receipt storage, rate limits, brand mark, Telegram parity, self-service email/password auth, Telegram channel actions, per-cycle allocation snapshots, shared savings channel, Render hosting, API-owned session cookie, static frontend, security baseline, content-security policy, custom auth with Resend, user-owned categories, fixed commitments reserved by nature, installment plans as forward schedules) |
| [docs/superpowers/](docs/superpowers) | Design specs and implementation plans for Phase 1 multi-user, frontend redesign, and Daftar visual system |
| [docs/demo-script.md](docs/demo-script.md) | 3–5 minute live demo walkthrough |
| [AGENTS.md](AGENTS.md) | Repository rules and quality gates |
