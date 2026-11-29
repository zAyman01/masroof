# Masroof (مصروف)

**Say what you spent. Masroof tells you what is safe to spend today, spots the patterns in your bills and everyday spending, and suggests what to change.** Code calculates every number and traces it to your own records.

Masroof is a voice-first money partner for salaried employees in Egypt. It is our project for the Orange Egypt **Build with AI** hackathon.

> **Status:** planning complete; the build starts on Day 1. See [docs/PLAN.md](docs/PLAN.md).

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

## Getting started

Once Task 0 in the plan lands:

```
pnpm install
cp .env.example .env.local   # add GEMINI_API_KEY and GEMINI_MODEL
pnpm db:push && pnpm db:seed
pnpm dev
```

## Team

| Role | Owns |
|---|---|
| A | Ledger, formulas, detectors, tests |
| B | Voice parsing, agent, grounding, eval |
| C | UI, seed data, interviews, slides, demo |
