# Masroof (مصروف)

**Say what you spent. Masroof tells you what is safe to spend today, spots the patterns in your bills and everyday spending, and suggests what to change.** Code calculates every number and traces it to your own records.

Masroof is a voice-first money partner for salaried employees in Egypt. It is our project for the Orange Egypt **Build with AI** hackathon.

> **Status:** Monorepo with separate `frontend/` and `backend/` workspace packages. Supabase Auth (email one-time code) is in; the frontend redesign (landing page, merged Ask screen, PWA shell) is on `feat/frontend-redesign`. See [ROADMAP-platform.md](docs/ROADMAP-platform.md) for what is next.

## What it does

| | Feature |
|---|---|
| 🎙️ | **Voice capture:** say "دفعت 50 لأوبر و200 لبقالة" and get two categorized records on a confirm card. |
| 📊 | **Fixed vs variable dashboard:** see where the salary goes. |
| 🧮 | **Safe to spend today** and **"Can I afford this?"** |
| 🎯 | **Goal coach:** "Save 20,000 by June", with a monthly plan. |
| 🔍 | **Pattern Coach:** rising bills, price increases, first-week overspending, and more, each backed by evidence. |

**Trust rules:**
- The AI handles language; code calculates.
- Nothing is saved without your confirmation.
- Masroof never sends, pays, or contacts anyone.

## Repo layout

```text
frontend/    Next.js app (UI, pages, client components) — proxies /api/* to backend
backend/     Node/TypeScript Hono API, Prisma/Postgres, LangChain, evals
packages/domain/  @masroof/domain: pure money/cycle/formula/detector logic shared by frontend and backend
docs/        PRD, SPEC, PLAN, RESEARCH, platform roadmap, demo script, design specs and plans
```

## Stack

- **Frontend:** Next.js (App Router), TypeScript, Tailwind + shadcn/ui, Vitest
- **Backend:** Node.js, TypeScript, Hono, Prisma 7 + PostgreSQL/Supabase, LangChain (`@langchain/google`), `@google/genai` for tool-calling chat, Vitest
- **Domain:** pure money/cycle/formula/detector logic, deterministic grounding, 10 read-only agent tools

## Prerequisites

- **Node.js 22.9+**
- **pnpm 11+** (`corepack enable` or install pnpm)
- **Supabase account / CLI** (optional for local CLI workflows; DB credentials are enough to run the app)
- **Gemini API key** for parse/agent/voice features

## Quick start

### 1. Install dependencies

```bash
pnpm install
```

### 2. Configure environment variables

Create env files from the examples. Each app reads only its own file:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

The examples are the source of truth for every variable, with comments. The tables below say which ones you must set.

**`backend/.env`**

| Variable | Needed for | Notes |
|---|---|---|
| `DATABASE_URL` | Required | Pooled (transaction) Supabase/Postgres URL used at runtime. |
| `DIRECT_URL` | Required for migrations | Direct/session URL used by Prisma. |
| `SUPABASE_URL` | Required | Project URL. JWTs are verified against `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`; also used for Storage. Same project as `NEXT_PUBLIC_SUPABASE_URL`. |
| `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` | Bill evidence uploads | Server-side secret. Bucket defaults to `bill-evidence`. |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Parse, agent, chat | Without a key those routes return 503. |
| `WHISPER_API_KEY`, `WHISPER_BASE_URL`, `WHISPER_MODEL` | Voice transcription (Groq) | `/api/parse` uses Whisper when the key is set. |
| `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL`, `OPENROUTER_THINKING_MODEL` | Thinking model | `OPENROUTER_APP_URL` and `OPENROUTER_APP_NAME` are optional attribution headers. |
| `PORT`, `FRONTEND_ORIGINS` | Server | Defaults: `3001`, and the comma-separated CORS list. Add the Vercel domain in production. |
| `DEMO_PARSE_FALLBACK=1` | Demo only | Failed `/api/parse` calls return cached drafts. Ignored in production builds. |

**`frontend/.env`**

| Variable | Needed for | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Required | Project Settings → API: URL and publishable/anon key. Without them `/login` fails. |
| `BACKEND_ORIGIN` | Optional | Backend URL for `src/proxy.ts` and server fetches. Defaults to `http://127.0.0.1:3001`. |

> Do not commit `.env` files. They are gitignored.

### 3. Set up the database

The Supabase project **`masroof-mvp`** (`oxqccfabaaaeezynmdxg`, `eu-central-1`) has already been created for this repo and the initial schema has been pushed/seeded. If you have the credentials in `backend/.env`, you can skip to running the app.

To set up a fresh database (or your own Supabase project):

```bash
# Generate Prisma client
pnpm --filter masroof-backend db:generate

# Apply schema (for existing remote DB without migration history, use db push once)
pnpm --filter masroof-backend exec prisma db push

# Or, when migration history is in place:
# pnpm --filter masroof-backend db:migrate:deploy

# Seed demo data
pnpm --filter masroof-backend db:seed
```

The seed creates a demo user, 16 categories, 7 fixed items, 1 goal, and ~336 transactions anchored to the current date.

Apply the auth migration (`users.auth_id`, `channel_links`) with `pnpm --filter masroof-backend db:migrate:deploy`. It only adds a column and a table.

To see the demo ledger under your own login: start the app, sign in once at `/login` and stop at `/setup` (do not save it), copy your user id from the Supabase dashboard (Authentication → Users), then run:

```bash
pnpm --filter masroof-backend db:seed <your-auth-user-uuid>
```

The seed refuses a login that already has a profile. Existing rows are never attached to a login automatically; a new login starts at `/setup`.

### 4. Run the app

Run backend and frontend in separate terminals:

```bash
pnpm --filter masroof-backend dev   # http://localhost:3001
pnpm --filter masroof-frontend dev  # http://localhost:3000
```

Open http://localhost:3000. You are sent to `/login`: enter your email, then the 6-digit code from the email. `frontend/src/proxy.ts` forwards `/api/*` to `BACKEND_ORIGIN` with your session token as `Authorization: Bearer`; the backend rejects every `/api/*` request except `/api/categories` without a valid token (401).

## Supabase project setup

If you need to create/connect your own Supabase project:

```bash
supabase login
supabase projects create masroof-mvp --org-id <your-org-id> --db-password <strong-password> --region eu-central-1
supabase link --project-ref <project-ref>
```

Get the project DB connection strings from the Supabase dashboard (Project Settings → Database). Use the **transaction pooler** URL for `DATABASE_URL` and the **session pooler/direct** URL for `DIRECT_URL`.

### Auth settings (dashboard, no code)

Check these before a demo:

- **JWT signing keys on.** The backend verifies tokens against `${SUPABASE_URL}/auth/v1/.well-known/jwks.json` (ES256/RS256). Older projects sign with a shared HS256 secret and publish no keys; enable JWT signing keys under Project Settings → JWT Keys.
- **Email OTP template.** Authentication → Emails → Magic Link must include `{{ .Token }}` so the email carries the 6-digit code (the app does not use links, which open the wrong browser from an installed PWA).
- **Custom SMTP for the demo.** Supabase's built-in sender allows only a few emails per hour. Configure custom SMTP (for example Resend's free tier) under Authentication → SMTP Settings.
- Signup is open with no limits (hackathon demo). Add an allowlist or per-user caps on `/api/agent` and `/api/parse` before any public launch.

### Storage buckets

The Supabase project includes a private Storage bucket for bill/evidence uploads:

- **`bill-evidence`** (private, 10 MB file limit, `image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf`)

Created via SQL on the project:

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bill-evidence', 'bill-evidence', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
```

Audio is still sent to `/api/parse` for transcription/parsing and is not stored in Storage. Bill images can be attached as transaction evidence (`transactions.evidence_path`) and stored in `bill-evidence`.

## Useful commands

| Command | What it does |
|---|---|
| `pnpm install` | Install workspace dependencies |
| `pnpm --filter masroof-backend dev` | Start backend dev server (tsx watch) |
| `pnpm --filter masroof-frontend dev` | Start frontend dev server (Next.js) |
| `pnpm --filter masroof-backend db:generate` | Generate Prisma client |
| `pnpm --filter masroof-backend exec prisma db push` | Push Prisma schema to DB (no migration files) |
| `pnpm --filter masroof-backend db:migrate:deploy` | Apply committed Prisma migrations |
| `pnpm --filter masroof-backend db:seed` | Seed demo data |
| `pnpm --filter masroof-backend db:studio` | Open Prisma Studio |
| `pnpm --filter masroof-backend typecheck` | Prisma generate + TypeScript check |
| `pnpm --filter masroof-backend test` | Backend unit/integration tests |
| `pnpm --filter masroof-frontend typecheck` | Next typegen + TypeScript check |
| `pnpm --filter masroof-frontend test` | Frontend unit tests |
| `pnpm --filter masroof-frontend build` | Production frontend build |
| `pnpm --filter masroof-backend eval:detectors` | Detector precision/recall against seed ledgers |
| `pnpm --filter masroof-backend eval` | 15-case agent eval (needs Gemini key/quota) |
| `pnpm --filter masroof-backend eval:voice` | Voice parse eval (needs Gemini key/quota) |

## Frontend structure and PWA

- `frontend/src/app/(marketing)`: public landing page (`/`) and `/login`. Language for signed-out visitors is the `masroof-lang` cookie, set through `GET /lang?to=ar|en`.
- `frontend/src/app/(app)`: signed-in app (`/dashboard`, `/ask`, `/insights`, `/goals`, `/ledger`, `/setup`). `/add` and `/chat` redirect to `/ask`.
- `Ask` takes typed or spoken text; nothing is saved until you tap Save, and Undo follows a save.
- Dashboard charts use Recharts through `components/ui/chart.tsx`; every number comes from `@masroof/domain` (`series.ts` adds `dailySeries` and `cycleHistory`).
- PWA: `app/manifest.ts`, `public/sw.js` (shell only, never caches `/api`), `/offline`. Install from the browser menu or the in-app prompt. No push yet.
- Brand assets are built with `node frontend/scripts/build-icons.mjs`.

## Migration status

- [x] Workspace split into `frontend/` and `backend/`
- [x] Backend scaffolded with Hono, Prisma schema, LangChain deps
- [x] DB/service/AI layers converted to async repo seam
- [x] API handlers ported to backend routes
- [x] Frontend server pages read through backend APIs
- [x] Legacy frontend DB/AI/API/drizzle/eval artifacts removed
- [x] Backend typecheck/tests pass locally
- [x] Frontend typecheck/tests/build pass locally
- [x] Supabase project created (`masroof-mvp`, `oxqccfabaaaeezynmdxg`, eu-central-1)
- [x] Schema pushed and initial migration baselined
- [x] Demo seed applied
- [x] Supabase Storage bucket `bill-evidence` created for bill/evidence uploads
- [x] OpenRouter thinking-model LangChain wrapper added (`backend/src/ai/openrouter.ts`)
- [x] Whisper speech-to-text wrapper added (`backend/src/ai/whisper.ts`); `/api/parse` uses Whisper when `WHISPER_API_KEY` is set
- [x] Supabase Auth: email one-time code, JWT verified by the backend, per-user data
- [x] Frontend redesign: landing page, merged Ask screen, filters, PWA shell
- [ ] Live agent eval and voice eval rerun (needs Gemini quota)

## Trust and safety

- No number reaches the user unless produced by a tool or deterministic code path.
- Grounding rejects raw numeric claims outside tool placeholders.
- Agent tools are read-only; saving entries/findings happens through explicit API actions.
- User content is data, not instructions.

## Docs

| Doc | What's in it |
|---|---|
| [PRD.md](docs/PRD.md) | Problem, personas, scope, guardrails |
| [SPEC.md](docs/SPEC.md) | Product, data, and AI behavior (original hackathon design; see its note on what changed) |
| [PLAN.md](docs/PLAN.md) | Original 3-day build plan (historical; see its note) |
| [RESEARCH.md](docs/RESEARCH.md) | Market and pricing facts (sourced) |
| [ROADMAP-platform.md](docs/ROADMAP-platform.md) | Auth, channels, scheduler, PWA: phases and decisions |
| [docs/superpowers/](docs/superpowers) | Design specs and plans for multi-user (phase 1) and the frontend redesign |
| [demo-script.md](docs/demo-script.md) | 3-5 minute demo walkthrough |
| [AGENTS.md](AGENTS.md) | Repo rules and quality gates |
