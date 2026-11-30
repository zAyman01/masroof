# Masroof (مصروف)

**Say what you spent. Masroof tells you what is safe to spend today, spots the patterns in your bills and everyday spending, and suggests what to change.** Code calculates every number and traces it to your own records.

Masroof is a voice-first money partner for salaried employees in Egypt. It is our project for the Orange Egypt **Build with AI** hackathon.

> **Status:** MVP built (PLAN tasks 0–16). Demo walkthrough: [docs/demo-script.md](docs/demo-script.md).

## What it does

| | Feature |
|---|---|
| 🎙️ | **Voice capture:** say "صرفت ٢٥٠ بنزين وبعدين ١٢٠ سوبرماركت" and get two categorized records on a confirm card. |
| 📊 | **Fixed vs variable dashboard:** see where the salary goes. |
| ✅ | **Safe to spend today** and **"Can I afford this?"** |
| 🎯 | **Goal coach:** "Save 20,000 by June", with a monthly plan. |
| 🔎 | **Pattern Coach:** rising bills, price increases, first-week overspending, and more, each backed by evidence. |

**Trust rules:**
- The AI handles language; code calculates.
- Nothing is saved without your confirmation.
- Masroof never sends, pays, or contacts anyone.

## Docs

| Doc | What's in it |
|---|---|
| [PRD](docs/PRD.md) | Problem, user, scope (MoSCoW), acceptance criteria, journey, demo script |
| [SPEC](docs/SPEC.md) | Architecture, data model, formulas, detectors, agent, grounding, evaluation |
| [PLAN](docs/PLAN.md) | 3-day, 3-person task plan with tests for each task |
| [RESEARCH](docs/RESEARCH.md) | Evidence, interviews, competitors, business model, risks |
| [Day 1 Blueprint (PDF)](docs/blueprint/Day1-Blueprint-Masroof.pdf) | The filled-in hackathon team sheet |

To regenerate the blueprint PDF after editing its content:

```
python docs/blueprint/fill_blueprint.py "<blank template>.pdf" docs/blueprint/Day1-Blueprint-Masroof.pdf
```

## Stack

Next.js (App Router) · TypeScript · Tailwind + shadcn/ui · SQLite + Drizzle · Gemini (`@google/genai`) · Vitest

## Run it

Needs Node 22.9 or newer (the scripts use `--env-file-if-exists`) and pnpm 11.

```
pnpm install
cp .env.example .env          # then fill in GEMINI_API_KEY
pnpm db:seed                  # wipes ./data/masroof.db and loads Karim's demo ledger relative to today
pnpm dev                      # http://localhost:3000 -> /dashboard
```

`.env` keys: `GEMINI_API_KEY` (required for voice/text parsing and chat), `GEMINI_MODEL` (default `gemini-3.5-flash`), `DATABASE_PATH` (default `./data/masroof.db`). The database is migrated automatically on first use, so there is no separate `db:push` step. `DEMO_PARSE_FALLBACK=1` is a demo-only switch, described in [docs/demo-script.md](docs/demo-script.md#fallbacks).

Checks:

| Command | What it does | Network |
|---|---|---|
| `pnpm test` | Vitest unit and integration tests | no |
| `pnpm typecheck` / `pnpm lint` / `pnpm build` | `tsc`, ESLint, production build | no |
| `pnpm eval:detectors` | Detector precision/recall against the seed ledgers | no |
| `pnpm eval` | 15-case agent eval (SPEC §10) against live Gemini. Add `--verbose` for replies, `--only=1,4` for a subset | Gemini |
| `pnpm eval:voice` | 15 synthetic Egyptian-Arabic clips in `tests/voice/` through the parser. `--text` also runs the text path | Gemini |

`pnpm eval` and `pnpm eval:voice` exit 0 even when rows FAIL or hit the quota, and print `SKIPPED` without a key. They are measurements, not CI gates: read the `TOTAL` line.

## Layout

```
src/
  app/          Next.js pages (setup, add, dashboard, chat, goals, insights, ledger) and /api/* route handlers
  components/   UI: recorder, confirm card, finding cards, goal form, chat thread
  domain/       pure logic: money, cycles, formulas, detectors (no db/ai/app imports)
  db/           Drizzle schema, repositories (every call takes userId), seed data and seed script
  services/     snapshot building, coach (findings + state), goals
  ai/           Gemini client, voice/text parser, agent loop, tools, grounding validator
  lib/          i18n, session, page view-models
scripts/        eval runners (eval.ts, eval-voice.ts, eval-detectors.ts) and their pure scorers
tests/          cross-module tests, eval cases, voice clips (tests/voice)
drizzle/        SQL migrations
docs/           PRD, SPEC, PLAN, RESEARCH, demo script
```

## Measured metrics

Measured on 2026-11-30 on branch `feat/mvp` (Task 16). Only numbers that were actually measured appear here.

| Metric | Result | How |
|---|---|---|
| Unit and integration tests | **631 / 631 passing** (37 files) | `pnpm test` |
| Typecheck, lint, build | clean | `pnpm typecheck && pnpm lint && pnpm build` |
| Detector precision | **100%** (126 TP, 0 FP) | `pnpm eval:detectors` |
| Detector recall | **100%** (126 TP, 0 FN) | `pnpm eval:detectors` |
| Control ledger findings | **0** at all 18 dates | `pnpm eval:detectors` |
| Voice parse accuracy | pending — Gemini quota exhausted on 2026-11-30; rerun `pnpm eval:voice` | 15 clips, record count / amounts / categories |
| Agent eval pass rate | pending — Gemini quota exhausted on 2026-11-30; rerun `pnpm eval --verbose` | 15 cases, SPEC §10 |
| Categorization accuracy (50 labeled expenses) | not measured — no 50-item labeled set exists yet | PRD §8 |
| Grounding (100% of numbers from placeholders) | covered by `pnpm eval` (pending quota); the validator is unit-tested and rejects any digit outside `{{tN.path}}` | PRD §8 |

Detector scope: 7 detectors × 3 scenarios (Karim with one planted pattern per detector; the flat control ledger; Karim cut to 2 cycles, which must be suppressed) × 18 fixed dates, matched on `type:series`. The seed ledgers were written to plant these patterns, so this shows the detectors find what they were built to find and stay quiet on healthy and short histories. It does not measure precision on real users' data.

## Team

| Role | Owns |
|---|---|
| A | Ledger, formulas, detectors, tests |
| B | Voice parsing, agent, grounding, eval |
| C | UI, seed data, interviews, slides, demo |
