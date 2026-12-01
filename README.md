# Masroof (مصروف)

**Say what you spent. Masroof tells you what is safe to spend today, spots the patterns in your bills and everyday spending, and suggests what to change.** Code calculates every number and traces it to your own records.

Masroof is a voice-first money partner for salaried employees in Egypt. It is our project for the Orange Egypt **Build with AI** hackathon.

> **Status:** Monorepo migration in progress on `refactor/backend-split`. Frontend and backend run as separate workspace packages; live Supabase migration/seed still needs production credentials.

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
backend/     Node/TypeScript Hono API, Prisma/Postgres, LangChain, domain logic, evals
docs/        PRD, SPEC, PLAN, RESEARCH, demo script
```

## Stack

- **Frontend:** Next.js (App Router), TypeScript, Tailwind + shadcn/ui, Vitest
- **Backend:** Node.js, TypeScript, Hono, Prisma 7 + PostgreSQL/Supabase, LangChain (`@langchain/google`), `@google/genai` for tool-calling chat, Vitest
- **Domain:** pure money/cycle/formula/detector logic, deterministic grounding, 10 read-only agent tools

## Run locally

Needs Node 22.9+ and pnpm 11.

```bash
pnpm install

# Backend env
cp backend/.env.example backend/.env
# set DATABASE_URL, DIRECT_URL, GEMINI_API_KEY

# Frontend env (optional; defaults to http://127.0.0.1:3001)
# set BACKEND_ORIGIN in frontend env if backend is elsewhere

# Generate Prisma client
pnpm --filter masroof-backend db:generate

# Run services in separate terminals
pnpm --filter masroof-backend dev   # http://localhost:3001
pnpm --filter masroof-frontend dev  # http://localhost:3000
```

### Environment variables

**backend/.env**

```env
DATABASE_URL=postgresql://...
DIRECT_URL=postgresql://...
GEMINI_API_KEY=...
GEMINI_MODEL=gemini-3.5-flash
PORT=3001
DEMO_PARSE_FALLBACK=0
```

**frontend**

```env
BACKEND_ORIGIN=http://127.0.0.1:3001
```

## Checks

| Command | What it does |
|---|---|
| `pnpm --filter masroof-backend typecheck` | Prisma generate + TypeScript check |
| `pnpm --filter masroof-backend test` | Backend unit/integration tests |
| `pnpm --filter masroof-frontend typecheck` | Next typegen + TypeScript check |
| `pnpm --filter masroof-frontend test` | Frontend unit tests |
| `pnpm --filter masroof-frontend build` | Production frontend build |
| `pnpm --filter masroof-backend eval:detectors` | Detector precision/recall against seed ledgers |
| `pnpm --filter masroof-backend eval` | 15-case agent eval (needs Gemini key) |
| `pnpm --filter masroof-backend eval:voice` | Voice parse eval (needs Gemini key) |

## Migration status

- [x] Workspace split into `frontend/` and `backend/`
- [x] Backend scaffolded with Hono, Prisma schema, LangChain deps
- [x] DB/service/AI layers converted to async repo seam
- [x] API handlers ported to backend routes
- [x] Frontend server pages read through backend APIs
- [x] Legacy frontend DB/AI/API/drizzle/eval artifacts removed
- [x] Backend typecheck/tests pass locally
- [x] Frontend typecheck/tests/build pass locally
- [ ] Supabase live migrate/seed/verification (needs `DATABASE_URL` + `DIRECT_URL`)
- [ ] Live agent eval and voice eval rerun (needs Gemini quota)

## Trust and safety

- No number reaches the user unless produced by a tool or deterministic code path.
- Grounding rejects raw numeric claims outside tool placeholders.
- Agent tools are read-only; saving entries/findings happens through explicit API actions.
- User content is data, not instructions.
