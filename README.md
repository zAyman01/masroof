# Masroof (مصروف)

**Say what you spent. Masroof tells you what is safe to spend today, spots the patterns in your bills and everyday spending, and suggests what to change.** Code calculates every number and traces it to your own records.

Masroof is a voice-first money partner for salaried employees in Egypt. It is our project for the Orange Egypt **Build with AI** hackathon.

> **Status:** Monorepo migration on `refactor/backend-split`. Frontend and backend are separate workspace packages. A Supabase project has been created and the schema/seed have been applied to it.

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
docs/        PRD, SPEC, PLAN, RESEARCH, demo script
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

Create env files from the examples:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

**`backend/.env`**

```env
# Pooled Supabase/PostgreSQL connection used by the running backend.
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=1
# Direct/session connection used by Prisma migrations.
DIRECT_URL=postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres

PORT=3001
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash

# Supabase Storage (bill evidence images)
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
SUPABASE_STORAGE_BUCKET=bill-evidence

# OpenRouter thinking model (LangChain ChatOpenAI-compatible)
OPENROUTER_API_KEY=your_openrouter_key
OPENROUTER_BASE_URL=https://openrouter.ai/api/v1
OPENROUTER_THINKING_MODEL=deepseek/deepseek-r1

# Whisper speech-to-text via Groq (OpenAI-compatible /audio/transcriptions)
WHISPER_API_KEY=your_groq_api_key
WHISPER_BASE_URL=https://api.groq.com/openai/v1
WHISPER_MODEL=whisper-large-v3-turbo

# Demo only: failed /api/parse calls return cached demo drafts. Never in production builds.
# DEMO_PARSE_FALLBACK=1
```

**`frontend/.env`**

```env
BACKEND_ORIGIN=http://127.0.0.1:3001
```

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

### 4. Run the app

Run backend and frontend in separate terminals:

```bash
pnpm --filter masroof-backend dev   # http://localhost:3001
pnpm --filter masroof-frontend dev  # http://localhost:3000
```

Open http://localhost:3000. The frontend proxies `/api/*` requests to `BACKEND_ORIGIN`.

## Supabase project setup

If you need to create/connect your own Supabase project:

```bash
supabase login
supabase projects create masroof-mvp --org-id <your-org-id> --db-password <strong-password> --region eu-central-1
supabase link --project-ref <project-ref>
```

Get the project DB connection strings from the Supabase dashboard (Project Settings → Database). Use the **transaction pooler** URL for `DATABASE_URL` and the **session pooler/direct** URL for `DIRECT_URL`.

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
| [SPEC.md](docs/SPEC.md) | Product, data, and AI behavior |
| [PLAN.md](docs/PLAN.md) | Build plan and progress |
| [RESEARCH.md](docs/RESEARCH.md) | Market and pricing facts (sourced) |
| [demo-script.md](docs/demo-script.md) | 3-5 minute demo walkthrough |
| [AGENTS.md](AGENTS.md) | Repo rules and quality gates |
