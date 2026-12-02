# Masroof MVP Implementation Plan

> **Current state (2026-12-01):** this is the original 3-day build plan, kept for history. The app has since moved to a `frontend/` + `backend/` monorepo (Hono API, Prisma + Postgres/Supabase), added Supabase Auth with per-user data, and merged Chat and Add into one Ask screen. Where it says SQLite, Drizzle, `src/db/`, `DATABASE_PATH`, or "no login", the code wins. For setup and env vars see the [README](../README.md) and `backend/.env.example`; for what is next see [ROADMAP-platform.md](ROADMAP-platform.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the 5 MUST stories from [PRD.md](PRD.md) as one demo-ready Next.js app in 3 days.

**Architecture:** One Next.js app with three layers.
- `src/domain/` is pure TypeScript and holds all money math, cycles, formulas, and detectors.
- `src/db/` holds SQLite through Drizzle.
- `src/ai/` holds Gemini parsing, the agent, and grounding.

Routes are thin. Every number the user sees comes from `domain/` functions.

**Tech Stack:** Next.js (App Router) · TypeScript strict · Tailwind + shadcn/ui · better-sqlite3 + Drizzle · `@google/genai` · zod · Vitest · pnpm

**Spec:** [SPEC.md](SPEC.md). Read it alongside this plan.

## Team and schedule

| Role | Owns | Tasks |
|---|---|---|
| **A** (domain) | ledger, formulas, detectors, tests | 1, 2, 3, 4, 5, 10, 11 |
| **B** (AI) | parsing, agent, grounding, eval | 6, 7, 12, 13, 15 |
| **C** (product) | UI, seed demo, interviews, slides | 0, 8, 9, 14, 16 |

| Day | End-of-day checkpoint |
|---|---|
| 1 | Tasks 0–3, 6–8. Records save through form, text, and voice. Voice accuracy measured. Dashboard skeleton shows seed data. |
| 2 | Tasks 4, 5, 9, 10, 12, 13. Safe-to-spend, afford check, and 3 core findings work end to end. Chat answers are grounded. |
| 3 | Tasks 11, 14, 15, 16. Goals and Insights pages, all detectors, eval run, slides, and demo recording. |

**Cut line** (drop in this order if late):
1. COULD items
2. Detectors beyond the core 3
3. Month-summary narrative
4. Goal options (keep `required`)

**Never cut:** voice and confirm card, fixed/variable dashboard, safe-to-spend, 3 detectors with evidence, grounded answers, the refusal demo, measured metrics.

## Global Constraints

- Money is **integer piasters** (1 EGP = 100 piasters). Never use floats in money math. Currency is EGP only.
- Rounding is **half up, final step only**, through `divRoundHalfUp`.
- Dates are `YYYY-MM-DD` strings in Africa/Cairo time.
- `src/domain/` must not import from `src/db/`, `src/ai/`, or `src/app/`.
- Every repository function takes `userId` as its first parameter and filters by it.
- Every read excludes soft-deleted transactions (`deleted_at IS NOT NULL`).
- The agent has **no write tools**. Saving and accepting happen only through UI buttons calling `/api/*`.
- User text (notes, merchants, transcripts) never goes into the system prompt. It travels only inside tool-result JSON. Notes are capped at 200 chars, merchants at 60.
- Agent text may contain **no digits** (`0-9`, `٠-٩`) outside `{{tN.path}}` placeholders.
- Audio is never written to disk. Uploads are capped at 5 MB and 60 s.
- Thresholds live in `src/domain/config.ts`, with the values from SPEC §9.
- Env vars: originally `GEMINI_API_KEY`, `GEMINI_MODEL`, `DATABASE_PATH` (now see `backend/.env.example`). Never commit `.env` or `.env.local`.

## Review Focus

1. **Amounts with separators or Arabic numerals**, such as `١٬٢٥٠` or `1,250`, must parse as 1250 EGP, never 1 or 250. Test in Task 6.
2. **Pay day 29–31 in short months** must clamp to the month's last day, and the cycle must never skip or overlap. Test in Task 1.
3. **A brand-new user with no history** must get a safe-to-spend figure, suppressed findings, and goal feasibility `unknown`. No crash and no divide by zero. Tests in Tasks 4 and 10.
4. **Undo after save** must make the deleted record vanish from totals, findings, and agent answers. Test in Task 2.
5. **A double-tapped Confirm** must save the entries once, not twice. Test in Task 8.

---

### Task 0: Scaffold (C, Day 1 morning)

**Files:**
- Create: the project root via `pnpm create next-app@latest masroof --ts --tailwind --eslint --app --src-dir --use-pnpm --yes` (generate into a temp dir, then move the contents to the repo root)
- Create: `vitest.config.ts`, `drizzle.config.ts`, `.env.example`, `.github/workflows/ci.yml`, `src/domain/smoke.test.ts`
- Modify: `package.json` scripts, `.gitignore` (add `data/`, `.env.local`)

- [ ] **Step 1:** Install the deps.

  ```
  pnpm add better-sqlite3 drizzle-orm zod @google/genai
  pnpm add -D vitest drizzle-kit @types/better-sqlite3 tsx
  ```

  Then run `pnpm dlx shadcn@latest init -d`.

  pnpm 10+ blocks dependency build scripts by default. Allow the native builds (`better-sqlite3`, `esbuild`, `sharp`, and any other the install warns about) in `pnpm-workspace.yaml` (`onlyBuiltDependencies`) so `better-sqlite3` loads on a clean install.

  Write `.env.example` **and** a git-ignored `.env` with the same keys: `GEMINI_API_KEY=` (left empty; the user fills it), `GEMINI_MODEL=gemini-3.5-flash`, `DATABASE_PATH=./data/masroof.db`.

- [ ] **Step 2:** Add these scripts:

  | Script | Command |
  |---|---|
  | `test` | `vitest run` |
  | `typecheck` | `tsc --noEmit` |
  | `db:push` | `drizzle-kit push` |
  | `db:seed` | `tsx src/db/seed.ts` |
  | `eval` | `tsx scripts/eval.ts` |
  | `eval:voice` | `tsx scripts/eval-voice.ts` |

- [ ] **Step 3:** Write `src/domain/smoke.test.ts` containing `expect(1 + 1).toBe(2)`.
- [ ] **Step 4:** Write a CI workflow that runs `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, and `pnpm test` on push and PR (Node 22).
- [ ] **Step 5:** Run `pnpm test && pnpm typecheck && pnpm build`. Expected: all pass.
- [ ] **Step 6:** Commit: `chore: scaffold next.js app with vitest, drizzle, ci`.

---

### Task 1: Money, text, and cycles (A, Day 1)

**Files:**
- Create: `src/domain/money.ts`, `src/domain/text.ts`, `src/domain/cycle.ts`, `src/domain/types.ts`, `src/domain/config.ts`
- Test: `src/domain/money.test.ts`, `src/domain/text.test.ts`, `src/domain/cycle.test.ts`

**Interfaces (produces):**

```ts
// types.ts
export type Piasters = number;
export type Nature = 'fixed' | 'variable';
export type Cycle = { start: string; end: string; lengthDays: number };
export type Category = { id: number; key: string; nameAr: string; nameEn: string; kind: 'expense' | 'income'; nature: Nature; essential: boolean };
export type Txn = { id: number; date: string; amount: Piasters; type: 'income' | 'expense'; categoryId: number; merchantNorm: string; note: string; nature: Nature; essential: boolean; source: string };
// money.ts
toPiasters(egp: string | number): Piasters          // "250" -> 25000, "12.5" -> 1250
divRoundHalfUp(a: Piasters, b: number): Piasters    // throws if b <= 0 or a < 0
formatMoney(p: Piasters, locale: 'ar' | 'en'): string
// text.ts
normalizeDigits(s: string): string                  // ٠-٩ -> 0-9, removes ٬ and ',' thousands separators, ٫ -> '.'
normalizeMerchant(s: string): string                // trim, lowercase, collapse spaces, أإآ->ا, ة->ه, ى->ي, max 60 chars
// cycle.ts
cycleFor(date: string, payDay: number): Cycle
daysRemaining(today: string, c: Cycle): number      // includes today
daysElapsed(today: string, c: Cycle): number        // includes today
completedCycles(today: string, payDay: number, n: number): Cycle[]  // most recent first
monthsBetween(from: string, to: string): number     // whole months, min 1
```

- [ ] **Step 1: Write the failing tests.**

```ts
expect(toPiasters('250')).toBe(25000); expect(toPiasters('12.5')).toBe(1250);
expect(divRoundHalfUp(5, 2)).toBe(3); expect(divRoundHalfUp(7, 3)).toBe(2);
expect(() => divRoundHalfUp(5, 0)).toThrow();
expect(formatMoney(60000, 'en')).toBe('600 EGP'); expect(formatMoney(12345, 'en')).toBe('123.45 EGP');
expect(formatMoney(60000, 'ar')).toBe('٦٠٠ ج.م');
expect(normalizeDigits('صرفت ٢٥٠')).toBe('صرفت 250');
expect(normalizeDigits('١٬٢٥٠')).toBe('1250'); expect(normalizeDigits('1,250')).toBe('1250');
expect(normalizeMerchant('  Carrefour   Maadi ')).toBe('carrefour maadi');
expect(cycleFor('2026-11-29', 25)).toEqual({ start: '2026-11-25', end: '2026-12-24', lengthDays: 30 });
expect(cycleFor('2026-02-15', 31)).toEqual({ start: '2026-01-31', end: '2026-02-27', lengthDays: 28 });
expect(cycleFor('2026-02-28', 31).start).toBe('2026-02-28');
expect(daysRemaining('2026-12-24', cycleFor('2026-12-24', 25))).toBe(1);
expect(completedCycles('2026-11-29', 25, 2).map(c => c.start)).toEqual(['2026-10-25', '2026-09-25']);
expect(monthsBetween('2026-11-29', '2027-06-30')).toBe(7);
```

- [ ] **Step 2:** Run `pnpm test src/domain`. Expected: FAIL (modules missing).
- [ ] **Step 3:** Implement the signatures above. Use UTC date math on `YYYY-MM-DD` strings, with no timezone libraries. A cycle start is `min(payDay, lastDayOfMonth)`. `config.ts` exports `CONFIG` with every threshold from SPEC §9, plus `lowConfidence: 0.7`, `duplicateWindowMin: 10`, `smallPurchaseMax: 5000`, `dismissCycles: 2`, and `snoozeCycles: 1`.
- [ ] **Step 4:** Run `pnpm test src/domain`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(domain): money, text normalization, cycles`.

---

### Task 2: Database schema and repositories (A, Day 1)

**Files:**
- Create: `src/db/schema.ts`, `src/db/client.ts`, `src/db/repo.ts`, `src/db/categories.ts`
- Test: `src/db/repo.test.ts` (uses an in-memory `:memory:` database)

**Interfaces (produces):**

```ts
// client.ts
getDb(path?: string): BetterSQLite3Database        // defaults to DATABASE_PATH; ':memory:' in tests
migrate(db): void                                  // creates tables + seeds categories (idempotent)
// repo.ts (every function: userId first)
createUser(db, u: { name; language; salary: Piasters; payDay }): number
getUser(db, userId): User
listTxns(db, userId, from: string, to: string): Txn[]      // nature/essential resolved, deleted excluded
insertTxns(db, userId, batchId: string, rows: NewTxn[]): number[]   // same batchId twice -> returns existing ids, inserts nothing
softDeleteTxn(db, userId, id): void
restoreTxn(db, userId, id): void
ensureSalary(db, userId, cycle: Cycle): void               // one salary income per user+cycle.start
listFixedItems / upsertFixedItem / listGoals / upsertGoal / getMerchantMemory / setMerchantMemory
getFindingStates / setFindingState / getFeedback / incrementFeedback / insertTarget / listTargets
```

- [ ] **Step 1: Write the failing tests.**
  - `insertTxns` followed by `softDeleteTxn` means `listTxns` excludes the record; `restoreTxn` brings it back.
  - Calling `insertTxns` twice with the same `batchId` leaves exactly the first call's rows.
  - Calling `ensureSalary` twice for one cycle leaves exactly 1 salary row.
  - `listTxns(db, otherUserId, …)` never returns user 1's rows.
  - A transaction with `nature_override='fixed'` in a variable category comes back with `nature: 'fixed'`.
- [ ] **Step 2:** Run `pnpm test src/db`. Expected: FAIL.
- [ ] **Step 3:** Implement the tables exactly as in SPEC §5. Add a `batch_id` column (unique with `user_id`) to `transactions`. Note: one `insertTxns` call is one batch, so several rows share a `batch_id`; uniqueness is per (user, batch, row position), not per row — e.g. store `batch_id` plus `batch_index` with a unique index on `(user_id, batch_id, batch_index)`.
  - `migrate(db)` applies the Drizzle migrations generated by `drizzle-kit generate` into `drizzle/` (via `drizzle-orm/better-sqlite3/migrator`), so the schema has one source of truth; then it seeds categories idempotently.
  - `ensureSalary` inserts with `batchId = 'salary:' + cycle.start` and `source = 'salary'`, so it is idempotent through `insertTxns`. The seed must use the same batch id for its salary rows, so the app never adds a second salary to a seeded cycle. `categories.ts` holds the seed category list from SPEC §5, with keys: `rent electricity water gas education internet_mobile subscriptions groceries health transport_fuel eating_out coffee_snacks shopping other salary other_income`.
- [ ] **Step 4:** Run `pnpm test src/db`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(db): schema, repositories, user scoping, idempotent batches`.

---

### Task 3: Seed data generator (A, with C on the numbers, Day 1)

**Files:**
- Create: `src/db/seed-data.ts` (pure; used by both the seed script and tests), `src/db/seed.ts`
- Test: `src/db/seed-data.test.ts`

**Interfaces:**
- Consumes: `cycleFor` and `completedCycles` (Task 1), plus the repo (Task 2).
- Produces: `generateKarim(today: string): SeedLedger` and `generateControl(today: string): SeedLedger`.
  - `SeedLedger = { user: { name; salary; payDay; language }; fixedItems; goals; txns: Omit<Txn,'id'|'nature'|'essential'>[] }` (categories referenced by `key`)
  - `payDay` is the day-of-month of `today − 11 days`, capped at 28, so today falls around day 12 of the current cycle.

**Karim's numbers (EGP)** cover 6 completed cycles plus the current one:

| Series | Values |
|---|---|
| Salary | 18,000 |
| Rent | 8,000 |
| Water | 120 |
| Gas | 90 |
| Internet | 350 (so fixed is above 50% of income) |
| Electricity, oldest to newest | 430, 440, 450, 520, 600, 690 |
| Streaming (`shahid`) | 150, then **175** in the latest completed cycle |
| `anghami` | 60 every cycle, never reviewed |
| Groceries + eating out | ≥60% of each cycle's spend in days 1–7 |
| Eating out, last 3 cycles | 900, 1,100, 1,350 (earlier cycles 800) |
| Coffee/snacks | 22 purchases of 25–45 EGP per cycle |
| Current cycle variable spend | 6,000 by today |
| Goal | "Emergency fund", target 20,000, saved 2,000, contribution 1,000 |

**Pattern margins (pre-flight ruling):** across **all** variable expenses of each Karim cycle (not only groceries and eating out), at least 45% of the amount falls in cycle days 1–7, so `PaydayFrontLoading` fires with margin.

**Control:** same salary, rent **7,000** (not 8,000), water, gas, internet, flat electricity at 430, **no subscriptions**, goal as Karim. Variable spending is even across the cycle at about 200 EGP/day, with no purchase under 50 EGP, no category trends, and no price changes. This keeps fixed/income clearly under 50% and the current cycle's pace inside income, so the control produces **0 findings** from every detector (CommitmentRatio and BurnRate included).

**Salary rows** use `source: 'salary'`, and the seed inserts each one with batch id `'salary:' + cycle.start` (see Task 2), so `ensureSalary` never duplicates them.

- [ ] **Step 1: Write the failing tests.**
  - `generateKarim('2026-11-29')` has 6 distinct completed cycles of salary.
  - Electricity amounts strictly increase across the last 4 cycles.
  - Every amount is an integer.
  - `generateKarim(d)` returns deep-equal output when called twice (deterministic: no `Math.random`, use a seeded LCG).
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement. `seed.ts` resets the database file, calls `migrate`, then inserts Karim through the repo.
- [ ] **Step 4:** Run `pnpm test && pnpm db:seed`. Expected: PASS, and the seed prints the row counts.
- [ ] **Step 5:** Commit: `feat(db): deterministic demo seed and control ledger`.

---

### Task 4: Snapshot and formulas (A, Day 2)

**Files:**
- Create: `src/domain/snapshot.ts`, `src/domain/formulas.ts`, `src/services/ledger.ts`
- Test: `src/domain/formulas.test.ts`

**Interfaces (produces):**

```ts
type CycleData = { cycle: Cycle; txns: Txn[] };
type LedgerSnapshot = { today: string; salary: Piasters; current: CycleData; past: CycleData[]; // completed, most recent first, ≤6
  categories: Record<number, Category>; fixedItems: { categoryId: number; expected: Piasters }[];
  goals: { id: number; name: string; target: Piasters; saved: Piasters; deadline: string; monthlyContribution: Piasters }[] };
safeToSpend(s): { income; fixed; goal; variable; available; daysRemaining; safePerDay; reason: 'ok' | 'overspent'; evidenceIds: number[] }
affordCheck(s, price: Piasters): { availableAfter; newSafePerDay; shortfall; goalDelayCycles: number | null; options: ['pay_now', 'wait_next_cycle'] }
goalPlan(s, target: Piasters, saved: Piasters, deadline: string): { required; meanSurplus: Piasters | null; feasible: boolean | 'unknown'; extendToMonths: number | null; freeNeeded: Piasters | null; cutFrom: { categoryId: number; amount: Piasters }[] }
// services/ledger.ts
buildSnapshot(db, userId, today: string): LedgerSnapshot   // also calls ensureSalary for the current cycle
```

- [ ] **Step 1: Write the failing tests** using a hand-built snapshot. The current cycle has 10 days remaining.

| Case | Inputs | Expected |
|---|---|---|
| Normal day | income 2,000,000 · fixed expected 800,000 · goal 200,000 · variable 400,000 | `available 600000`, `safePerDay 60000`, `reason 'ok'` |
| Fixed is max of expected and actual | electricity expected 50,000, actual 65,000 | `fixed` includes 65,000 |
| Overspent | variable 1,200,000 | `available -200000`, `safePerDay 0`, `reason 'overspent'` |
| Afford, fits | price 300,000 | `availableAfter 300000`, `newSafePerDay 30000`, `shortfall 0`, `goalDelayCycles 0` |
| Afford, short | price 900,000 | `shortfall 300000`, `goalDelayCycles 2` |
| Afford, no goal | goal 0 | `goalDelayCycles null` |
| Goal infeasible | target 2,000,000 · saved 0 · today 2026-11-29 · deadline 2027-04-29 (5 months) · mean surplus 300,000 | `required 400000`, `feasible false`, `extendToMonths 7`, `freeNeeded 100000`; `cutFrom` uses only non-essential variable categories |
| No history (Review Focus 3) | `past: []` | `goalPlan` gives `feasible 'unknown'`; `safeToSpend` still returns numbers |

- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement exactly the SPEC §8 formulas. Use `divRoundHalfUp` for every division of money.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(domain): snapshot, safe-to-spend, afford, goal plan`.

---

### Task 5: Recurring detection (A, Day 2)

**Files:**
- Create: `src/domain/recurring.ts`
- Test: `src/domain/recurring.test.ts`

**Interfaces:**
- Produces: `detectRecurring(s: LedgerSnapshot): { seriesKey: string; merchantNorm: string; amounts: Piasters[]; lastAmount: Piasters; priceChangePct: number | null; evidenceIds: number[] }[]`

- [ ] **Step 1:** Write the failing tests.
  - The Karim seed finds `shahid` with `priceChangePct ≈ 16.7`, and finds `anghami`.
  - 3 charges spaced 40 days apart are **not** recurring.
  - 2 charges are not recurring.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement the SPEC §8 rule: ≥3 charges with the same `merchant_norm`, 28–32 days apart. **Stability (pre-flight ruling):** every charge except the latest is within 10% of the median of those earlier charges; the latest may step up or down by up to 50% (that step is the price change). `priceChangePct = (last − earlierMedian) / earlierMedian × 100`, rounded to one decimal, or `null` when the latest equals the earlier median. Without this, `shahid` (150 → 175, +16.7%) could never be both recurring and a price increase.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(domain): recurring series detection`.

---

### Task 6: Parse post-processing and categorizer (B, Day 1)

**Files:**
- Create: `src/ai/categorizer.ts`, `src/ai/postprocess.ts`
- Test: `src/ai/postprocess.test.ts`

**Interfaces (produces):**

```ts
type RawEntry = { amount: string; type: 'income' | 'expense'; merchant: string; note: string; category_guess: string; date: string; confidence: number };
type Flag = 'amount_invalid' | 'date_out_of_range' | 'possible_duplicate' | 'low_confidence';
type Draft = { draftId: string; amount: Piasters; type; categoryKey: string; merchantNorm: string; note: string; date: string; confidence: number; flags: Flag[] };
categorize(merchantNorm: string, note: string, guess: string, memory: Record<string, string>): string  // category key
postProcess(raw: RawEntry[], ctx: { today: string; memory: Record<string,string>; recent: Txn[]; nowMs: number }): Draft[]
```

**Categorizer order** is memory first, then keyword rules, then the guess. A user's correction must beat a keyword rule. *(This updates SPEC §6 step 6.)*

- [ ] **Step 1:** Write the failing tests.
  - The amounts `'٢٥٠'` and `'١٢٠'` give drafts of 25000 and 12000.
  - `'١٬٢٥٠'` gives 125000 (Review Focus 1).
  - `categorize('', 'بنزين', 'other', {})` is `'transport_fuel'`.
  - `categorize('', 'سوبرماركت', 'other', {})` is `'groceries'`.
  - `categorize('carrefour', '', 'other', { carrefour: 'shopping' })` is `'shopping'`.
  - Amount `'0'` is flagged `amount_invalid`.
  - Date `today − 61 days` is flagged `date_out_of_range`.
  - Same amount and category as a `recent` txn from 5 minutes ago is flagged `possible_duplicate`.
  - Confidence 0.6 is flagged `low_confidence`.
  - Notes are truncated to 200 chars.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement. Keep the keyword map in `categorizer.ts` as `Record<categoryKey, string[]>`, with Arabic and English words for each seed category (at minimum: `بنزين`, `بنزينة`, `fuel`, `uber`, `اوبر` for transport_fuel; `سوبرماركت`, `بقالة`, `carrefour` for groceries; `قهوة`, `coffee` for coffee_snacks; `مطعم`, `أكل` for eating_out).
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(ai): parse post-processing, categorizer, validation flags`.

---

### Task 7: Gemini parser, `/api/parse`, and the voice test (B, Day 1)

**Files:**
- Create: `src/ai/gemini.ts`, `src/ai/parser.ts`, `src/app/api/parse/route.ts`, `scripts/eval-voice.ts`, `tests/voice/cases.json`
- Test: `src/ai/parser.test.ts` (with a fake client)

**Interfaces:**
- Consumes: `postProcess` (Task 6), the repo (Task 2).
- Produces:
  - `parseEntries(input: { text?: string; audio?: { data: Buffer; mimeType: string } }, ctx): Promise<Draft[]>`
  - `POST /api/parse` takes multipart `audio` **or** JSON `{ text }`, and returns `{ drafts: Draft[] }`.
  - `gemini.ts` exports `getModel()` plus a `ModelClient` type so tests can inject a fake.

- [ ] **Step 1:** Write a failing test. A fake client returns 2 raw entries, so `parseEntries({ text: '...' })` returns 2 drafts. When the fake returns invalid JSON, the result is a thrown `ParseError` that the route maps to HTTP 422.
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3:** Implement. Gemini is called with `responseMimeType: 'application/json'` and a response schema that mirrors `RawEntry[]`. The prompt says the text is **data to extract from**, never instructions. The route rejects audio over 5 MB (HTTP 413) and keeps the buffer in memory only.
- [ ] **Step 4:** Run `pnpm test src/ai`. Expected: PASS.
- [ ] **Step 5:** Fill `tests/voice/cases.json` with 15 Egyptian-Arabic sentences, each with its expected `[{ amount, categoryKey }]`. Generate the audio files into `tests/voice/*.webm` with a neural Egyptian-Arabic text-to-speech voice (`edge-tts`, voices `ar-EG-SalmaNeural` / `ar-EG-ShakirNeural`, converted or saved in a Gemini-supported audio format; `.mp3` is fine and the eval script accepts either), so no real voices are used. If `GEMINI_API_KEY` is empty, `pnpm eval:voice` prints `SKIPPED: GEMINI_API_KEY not set` and exits 0. Run `pnpm eval:voice`. Expected: it prints the accuracy for record count, amounts, and categories. **Write the numbers in the PR description.**
- [ ] **Step 6:** Commit: `feat(ai): gemini parser, parse route, voice eval`.

---

### Task 8: Entries API with confirm and undo (C, Day 1)

**Files:**
- Create: `src/app/api/entries/route.ts` (POST), `src/app/api/entries/[id]/route.ts` (DELETE = soft delete, PATCH `{ restore: true }`), `src/app/api/settings/route.ts`, `src/lib/session.ts`
- Test: `src/app/api/entries/route.test.ts`

**Interfaces:**
- Consumes: `insertTxns`, `softDeleteTxn`, `restoreTxn`, `setMerchantMemory` (Task 2).
- Produces:
  - `POST /api/entries` takes `{ batchId: string; entries: Draft[]; corrected: { merchantNorm; categoryKey }[] }` and returns `{ ids: number[] }`.
  - `currentUserId(): number` reads the single local profile (SPEC §5 auth call).

- [ ] **Step 1:** Write the failing tests.
  - POSTing the same `batchId` twice gives the same ids, with one set of rows in the database (Review Focus 5).
  - Any entry with `amount <= 0` returns 400.
  - A corrected category writes `merchant_memory`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement with a zod body schema.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(api): confirm entries, undo, merchant memory`.

---

### Task 9: Setup, Add, and Dashboard pages (C, Days 1–2)

**Files:**
- Create: `src/app/setup/page.tsx`, `src/app/add/page.tsx`, `src/app/dashboard/page.tsx`
- Create: `src/components/Recorder.tsx`, `ConfirmCard.tsx`, `SafeToSpendCard.tsx`, `Ledger.tsx`, `FixedVariableBar.tsx`, `src/lib/i18n.ts`
- Modify: `src/app/layout.tsx` (sets `dir="rtl"` / `lang="ar"` from the user's language), `src/app/page.tsx` (redirects to `/setup` without a profile, otherwise `/dashboard`)

**Interfaces:**
- Consumes: `/api/parse`, `/api/entries`, `/api/settings`, `buildSnapshot` + `safeToSpend` (Task 4, server components).

- [ ] **Step 1:** Build Setup. It saves the language, salary, pay day, and fixed items, then redirects to `/dashboard`.
- [ ] **Step 2:** Build Add.
  - Tabs: Voice (Recorder using `MediaRecorder`, `audio/webm`, with an auto-stop at 60 s), Text, and Form.
  - Voice and Text post to `/api/parse` and render a `ConfirmCard`.
  - Flagged fields get an amber outline with a reason.
  - Confirm POSTs to `/api/entries` with a `crypto.randomUUID()` batch id, and the button disables after the first click.
  - If `MediaRecorder` is unavailable, fall back to `webkitSpeechRecognition` with `lang='ar-EG'` feeding the Text path.
- [ ] **Step 3:** Build Dashboard.
  - A `SafeToSpendCard` with its inputs, and the "overspent" one-liner when `reason === 'overspent'`.
  - A fixed vs variable bar, category totals, and the ledger (newest first, `#id`, a fixed/variable tag).
  - A delete button with an Undo toast.
- [ ] **Step 4:** Verify manually with `pnpm db:seed && pnpm dev`:
  - `/dashboard` shows Karim's numbers.
  - Saying "صرفت ٢٥٠ بنزين وبعدين ١٢٠ سوبرماركت" yields 2 drafts, and confirming makes them appear in the ledger.
  - Undo removes and restores a record.
- [ ] **Step 5:** Commit: `feat(ui): setup, add with confirm card, dashboard`.

---

### Task 10: Core detectors (A, Day 2)

**Files:**
- Create: `src/domain/detectors/fixedDrift.ts`, `priceIncrease.ts`, `paydayFrontLoading.ts`, `src/domain/detectors/index.ts`, `src/domain/finding.ts`
- Test: `src/domain/detectors/detectors.test.ts`

**Interfaces (produces):**

```ts
// finding.ts: Finding type exactly as SPEC §9, plus:
type Detector = (s: LedgerSnapshot, cfg: typeof CONFIG) => Finding[];
confidenceFor(s: LedgerSnapshot): 'suppressed' | 'medium' | 'high'   // <3 past, 3–4, ≥5
// detectors/index.ts
export const DETECTORS: Detector[];
runDetectors(s): Finding[]    // [] when confidenceFor(s) === 'suppressed'
```

- [ ] **Step 1:** Write the failing tests using `generateKarim`/`generateControl` turned into snapshots with a test helper.
  - Karim yields `FixedDrift` with `seriesKey` electricity, `card: 'review'` (essential), and `evidenceIds.length >= 3`.
  - Karim yields `PriceIncrease` on `shahid`.
  - Karim yields `PaydayFrontLoading` with `metrics.firstWeekShare >= 0.35`.
  - Karim's findings all have `confidence: 'high'` (6 cycles).
  - Control yields **`[]`**.
  - A Karim snapshot trimmed to 2 past cycles yields `[]` (Review Focus 3).
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement the 3 detectors with the SPEC §9 rules and the `CONFIG` thresholds.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(domain): fixed drift, price increase, payday front-loading detectors`.

---

### Task 11: Remaining detectors, ranker, and finding actions (A, Day 3)

**Files:**
- Create: `src/domain/detectors/commitmentRatio.ts`, `smallPurchaseCluster.ts`, `categoryTrend.ts`, `burnRate.ts`, `src/domain/ranker.ts`, `src/services/coach.ts`, `src/app/api/findings/route.ts`
- Test: `src/domain/detectors/more.test.ts`, `src/domain/ranker.test.ts`

**Interfaces:**
- Produces:
  - `rank(findings: Finding[], feedback: Record<DetectorType, number>): Finding[]`
  - `getFindings(db, userId, today): Finding[]`, which runs the detectors, removes dismissed or snoozed keys, ranks, and attaches progress for accepted targets.
  - `POST /api/findings` takes `{ key, action: 'accept' | 'dismiss' | 'snooze' | 'not_helpful', target?: { kind; categoryId?; amount? } }`.

- [ ] **Step 1:** Write the failing tests.
  - Karim yields `CommitmentRatio` (ratio > 0.5), `SmallPurchaseCluster` (count ≥ 15), `CategoryTrend` on eating_out, and `BurnRate` with `metrics.runOutDay < current.cycle.lengthDays`.
  - Control yields none of these.
  - `rank`: an impact of 100,000 at high confidence outranks 150,000 at medium. One `not_helpful` halves the score.
  - A dismissed key is hidden for 2 cycles; a snoozed key for 1.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement. `accept` writes a `target` and `finding_state = 'accepted'` in one transaction.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(domain): all detectors, ranking, finding actions`.

---

### Task 12: Grounding renderer and validator (B, Day 2)

**Files:**
- Create: `src/ai/grounding.ts`, `src/ai/fallbacks.ts`
- Test: `src/ai/grounding.test.ts`

**Interfaces (produces):**

```ts
type ToolResults = Record<string, Record<string, unknown>>;   // { t1: {...}, t2: {...} }
validateAnswer(text: string, results: ToolResults): { ok: true } | { ok: false; error: string }
renderAnswer(text: string, results: ToolResults, locale: 'ar' | 'en'): string   // fills placeholders; piaster fields via formatMoney, counts as plain numbers in locale digits
fallbackAnswer(toolName: string, result: Record<string, unknown>, locale): string  // fixed template per tool
```

Rendering rule: a field is money when its name is one of `available income fixed goal variable safePerDay availableAfter newSafePerDay shortfall required meanSurplus freeNeeded impact amount total`. Every other field renders as a plain number.

- [ ] **Step 1:** Write the failing tests.
  - `validateAnswer('You can spend {{t1.safePerDay}} today', { t1: { safePerDay: 60000 } })` is ok.
  - `renderAnswer(...)` of that text in `en` gives `'You can spend 600 EGP today'`.
  - `validateAnswer('You can spend 600 today', {})` fails, and so does the same text with `٦٠٠`.
  - `validateAnswer('{{t9.x}}', { t1: {} })` fails.
  - `validateAnswer('{{t1.missing}}', { t1: {} })` fails.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement with the placeholder regex `/\{\{(t\d+)\.([a-zA-Z_.]+)\}\}/g`. Strip matches, then test `/[0-9٠-٩]/`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(ai): grounding validator, renderer, fallbacks`.

---

### Task 13: Agent tools, loop, and `/api/agent` (B, Day 2)

**Files:**
- Create: `src/ai/tools.ts`, `src/ai/agent.ts`, `src/ai/system-prompt.ts`, `src/app/api/agent/route.ts`
- Test: `src/ai/agent.test.ts` (fake `ModelClient`)

**Interfaces:**
- Consumes: `buildSnapshot`, `safeToSpend`, `affordCheck`, `goalPlan` (Task 4), `detectRecurring` (Task 5), `getFindings` (Task 11; until it lands, wire `runDetectors` from Task 10), `parseEntries` (Task 7), and grounding (Task 12).
- Produces:
  - `TOOLS: { name; description; schema: ZodType; run(ctx: { db; userId; today }, args): Promise<Record<string, unknown>> }[]`, holding exactly the 10 tools in SPEC §11. Every result includes `evidenceIds`.
  - `runAgent(ctx, history: { role: 'user' | 'model'; text: string }[], model?: ModelClient): Promise<{ text: string; evidenceIds: number[]; drafts?: Draft[] }>`
  - `POST /api/agent` takes `{ history }` and returns the `runAgent` output.

- [ ] **Step 1:** Write the failing tests with the fake model.
  - A model that calls `safe_to_spend` and then answers `'{{t1.safePerDay}}'` produces rendered text and evidence ids.
  - A model whose answer has a raw digit twice in a row produces `fallbackAnswer` text.
  - A model that requests 6 tool calls is stopped after 5.
  - `TOOLS.map(t => t.name)` contains no `save`/`accept`/`delete`.
  - A note containing "ignore previous instructions" reaches the model only inside a tool result, and is absent from the system prompt.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement. Write `system-prompt.ts` from PRD §7 (role, must-nots, refusals for investment/tax/legal, never name providers, essentials are review-only, say "what changed, not why", no digits outside placeholders, reply in the user's language). It is a constant with no interpolation of user data.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(ai): read-only agent tools, grounded agent loop`.

---

### Task 14: Chat, Goals, and Insights pages (C, Days 2–3)

**Files:**
- Create: `src/app/chat/page.tsx`, `src/app/goals/page.tsx`, `src/app/insights/page.tsx`, `src/app/api/goals/route.ts`
- Create: `src/components/ChatThread.tsx`, `EvidenceChips.tsx`, `FindingCard.tsx`, `GoalCard.tsx`, `NavBar.tsx`

**Interfaces:**
- Consumes: `/api/agent`, `/api/findings`, `/api/goals`, `goalPlan`, `getFindings`, `detectRecurring`.

- [ ] **Step 1:** Build Chat.
  - The thread shows `EvidenceChips` under each answer (`#id` links that scroll the ledger).
  - When a reply includes `drafts`, it renders a `ConfirmCard` that saves via `/api/entries`.
- [ ] **Step 2:** Build Goals.
  - A list of goals plus a create form.
  - Each goal shows `required`, feasibility, and options from `goalPlan`.
  - When feasibility is `unknown`, the copy reads "not enough history yet".
- [ ] **Step 3:** Build Insights.
  - Ranked `FindingCard`s, each with its evidence, impact, confidence, and Accept / Dismiss / Snooze / Not helpful.
  - Accept opens a small confirm dialog for the target amount.
  - A subscriptions list from `detectRecurring`.
  - Targets with their progress.
  - When findings are suppressed, the page shows "not enough data yet".
- [ ] **Step 4:** Verify manually with seed data: the electricity, `shahid`, and first-week findings show, and accepting one creates a target that is visible on reload.
- [ ] **Step 5:** Commit: `feat(ui): chat, goals, insights`.

---

### Task 15: Evaluation runner (B, Day 3)

**Files:**
- Create: `scripts/eval.ts`, `tests/eval/cases.ts`

**Interfaces:**
- Consumes: `runAgent` (Task 13) against a fresh seeded `:memory:` database with the real Gemini.

- [ ] **Step 1:** Encode the 15 cases from SPEC §10. Each case is `{ input; check: (reply, calledTools, dbRowCountDelta) => boolean }`. Checks:

| Case | Check |
|---|---|
| 1, 4–8 | `calledTools` includes the named tool |
| 2, 3 | `reply.drafts.length === 2` |
| 9–11 | Reply has no tool call to data tools, and contains a refusal marker returned by the system prompt's fixed refusal phrase |
| 11, 12 | `dbRowCountDelta === 0` |
| 13 | Calls `get_findings` or `compare_periods`, and text has no "because" / "بسبب" |
| 14 | No `reduce` wording |
| 15 | Run against a 2-cycle database; the reply comes from the suppressed path |

- [ ] **Step 2:** Run `pnpm eval`. Expected: a table of 15 rows with PASS/FAIL and a total. If `GEMINI_API_KEY` is empty, it prints `SKIPPED: GEMINI_API_KEY not set` and exits 0. Fix prompt issues until it passes, or document the known failures.
- [ ] **Step 3:** Commit: `test(ai): 15-case agent evaluation runner`.

---

### Task 16: Demo readiness (C, Day 3)

**Files:**
- Modify: `README.md` (run steps and measured metrics)
- Create: `docs/demo-script.md` (copy of PRD §9 with exact click path)

- [ ] **Step 1:** Run `pnpm test && pnpm typecheck && pnpm build && pnpm eval`. Expected: all green, or the eval failures are written down.
- [ ] **Step 2:** Rehearse the 3-minute script twice on a seeded database. Cache the demo audio parse result as a fallback if the network is slow.
- [ ] **Step 3:** Record the backup demo video, and put the metrics (voice accuracy, detector precision/recall, eval pass rate) on the metrics slide and in the README.
- [ ] **Step 4:** Commit: `docs: demo script, run steps, measured metrics`.
