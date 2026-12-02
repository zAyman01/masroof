# Frontend Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Masroof an identity (logo, tokens, light and dark), a public marketing site, an installable mobile-style app shell, a charted dashboard, and one merged Ask page with one-tap confirm.

**Architecture:** One Next.js app (`frontend/`) split into `(marketing)` and `(app)` route groups that share tokens and components. Charts are Recharts through shadcn's `chart` component, fed by two new pure domain functions (`dailySeries`, `cycleHistory`) exposed on the existing `/api/dashboard`. The agent, grounding and confirm-before-save rules do not change.

**Tech Stack:** Next.js 16.4.6 (App Router, `proxy.ts`), React 19.3, Tailwind 4, shadcn + base-ui, lucide-react, Recharts (new), Vitest, `@masroof/domain` (pnpm workspace), Hono backend.

**Spec:** [2026-12-01-frontend-redesign-design.md](../specs/2026-12-01-frontend-redesign-design.md). Read it alongside this plan. `frontend/AGENTS.md` says this Next.js differs from training data: read the relevant guide under `frontend/node_modules/next/dist/docs/` before writing manifest, metadata, route-group or proxy code.

## Global Constraints

- Money is integer piasters. All formatting goes through `@masroof/domain/money` `formatMoney(p, locale)`. Chart code may divide by 100 only to place geometry, never to display or sum.
- Every number on screen comes from `@masroof/domain` through the backend. No new arithmetic in components beyond layout.
- The agent has no write tools. Entries are saved only by the Save button calling `/api/entries` with a `crypto.randomUUID()` batch id; the button disables after the first tap.
- Bottom tab bar has exactly 4 items: Home (`/dashboard`), Ask (`/ask`, raised centre), Insights (`/insights`), Goals (`/goals`). Ledger and Settings sit outside it.
- URLs kept: `/dashboard`, `/insights`, `/goals`, `/ledger`, `/setup`, `/login`. `/add` and `/chat` redirect to `/ask`.
- Chart categorical palette (light, validated with `validate_palette.js`): `#17917b` variable, `#5a6fd0` fixed, `#d0821a` warning/projection, `#c2457f` overspend. Amber has 2.97:1 contrast, so amber marks always carry a visible label or table view. Dark values must also pass the validator against the dark surface.
- Chart rules: one y-axis (never dual), legend only for 2+ series, at most 6 categories then "Other", every chart has a text summary, a "view as table" toggle, empty and loading states, tooltips reachable by keyboard.
- UI rules: 44px touch targets, visible focus ring, `prefers-reduced-motion` honoured, tabular numerals (`.num`) for money, safe-area insets, no emoji icons, Arabic first with full RTL and an English toggle. i18n: every new string goes in `frontend/src/lib/i18n.ts` in both `ar` and `en` (the test in `i18n.test.ts` enforces equal key sets).
- Service worker caches the app shell and `/offline` only. It never caches `/api/*` or signed-in HTML.
- No push code, no Telegram, no server-side conversations, no schema change.
- Commands (run from repo root): domain `pnpm -C packages/domain test`, backend `pnpm -C backend test` and `pnpm -C backend typecheck`, frontend `pnpm -C frontend test`, `pnpm -C frontend typecheck`, `pnpm -C frontend lint`, `pnpm -C frontend build`.

## Review Focus

1. **Brand-new user, no history:** dashboard must render every chart's empty state with no `NaN`, no divide by zero, no crash (Tasks 1, 7, 8).
2. **Signed-out routing:** `/` and `/offline` public; `/dashboard` and the rest redirect to `/login`; `/api/*` stays Bearer-guarded; signed-in `/` goes to `/dashboard` (Task 4).
3. **Service worker privacy:** after sign-out, going offline must show `/offline`, never a cached dashboard or API response (Task 6).
4. **Arabic digits and RTL in charts:** axis ticks, tooltips and KPI numbers use locale digits; axes and tooltips mirror correctly in RTL (Task 7).
5. **Ask edge cases:** double-tapped Save saves once; Undo after save removes the rows from totals; mic permission denied falls back to typing; a failed answer is never sent back to the model (Task 9).

---

### Task 1: Chart series in the domain and dashboard API (branch + backend)

**Files:**
- Create: `packages/domain/src/series.ts`, `packages/domain/src/series.test.ts`
- Modify: `backend/src/routes/dashboard/route.ts`
- Reference: `packages/domain/src/detectors/burnRate.ts` (reuse its run-out arithmetic; extract a shared helper into `series.ts` or `formulas.ts` if the formula is inline), `backend/tests/helpers/snapshots.ts` (Karim and control snapshots)

**Interfaces:**
- Consumes: `LedgerSnapshot` (`packages/domain/src/snapshot.ts`), `fixedTotal(s, txns)` and `safeToSpend(s)` from `formulas.ts`, `daysElapsed` from `cycle.ts`.
- Produces:

```ts
export type DayPoint = { date: string; day: number; income: Piasters; spendTotal: Piasters; spendVariable: Piasters }; // cumulative through that day, day is 1-based
export type DailySeries = { lengthDays: number; points: DayPoint[]; projectedRunOutDay: number | null }; // points: day 1..today only
export type CyclePoint = { start: string; end: string; income: Piasters; fixed: Piasters; variable: Piasters; net: Piasters; current: boolean };
export function dailySeries(s: LedgerSnapshot): DailySeries;
export function cycleHistory(s: LedgerSnapshot): CyclePoint[]; // oldest first: completed cycles (at most 6) then the current one
```

- [ ] **Step 1:** Create branch `feat/frontend-redesign` from the current branch (`git switch -c feat/frontend-redesign`).
- [ ] **Step 2: Write failing tests** in `series.test.ts` (use the Karim and control snapshots from `backend/tests/helpers/snapshots.ts`; if that helper is not importable from the domain package, build a small hand snapshot in the test):
  - `dailySeries(karim).points.length === daysElapsed(today, cycle)` and `points[k].spendTotal` is non-decreasing.
  - Last point's `spendVariable` equals `safeToSpend(karim).variable`.
  - Karim: `projectedRunOutDay` is a number `< lengthDays`; control: `null`.
  - Today is the last day of the cycle: `projectedRunOutDay === null`.
  - Empty snapshot (`past: []`, no txns): `points` has day-1 point with zeros, `projectedRunOutDay === null`, no `NaN`.
  - `cycleHistory(karim).length === 7`, last has `current: true`, first is oldest, `net === income - fixed - variable` for every point.
  - `cycleHistory(emptySnapshot)` returns exactly one point (the current cycle).
- [ ] **Step 3:** Run `pnpm -C packages/domain test series`. Expected: FAIL (module missing).
- [ ] **Step 4:** Implement `dailySeries` and `cycleHistory` in `series.ts` per the interfaces. `fixed` uses `fixedTotal(s, txns)`; `variable` is the sum of expense txns with nature `variable`; `income` is the sum of income txns. Run-out day uses the same arithmetic as the `BurnRate` detector (daily burn from variable spend so far; null when burn is 0 or run-out is on or after the last day).
- [ ] **Step 5:** Run `pnpm -C packages/domain test`. Expected: all PASS.
- [ ] **Step 6:** In `backend/src/routes/dashboard/route.ts` add `daily: dailySeries(snapshot)` and `history: cycleHistory(snapshot)` to the JSON. Do not change existing fields. Run `pnpm -C backend typecheck && pnpm -C backend test`. Expected: PASS.
- [ ] **Step 7:** Commit: `feat(domain): daily series and cycle history for dashboard charts`.

---

### Task 2: Tokens, themes, chart colours (frontend)

**Files:**
- Modify: `frontend/src/app/globals.css`
- Create: `frontend/src/lib/chart-colors.ts`, `frontend/src/lib/chart-colors.test.ts`, `frontend/src/components/ThemeToggle.tsx`, `frontend/src/lib/theme.ts`, `frontend/src/lib/theme.test.ts`

**Interfaces:**
- Produces:

```ts
// chart-colors.ts
export type ChartMode = "light" | "dark";
export const CHART_COLORS: Record<ChartMode, { variable: string; fixed: string; warning: string; over: string }>;
// theme.ts
export type Theme = "light" | "dark" | "system";
export function resolveTheme(stored: string | null, prefersDark: boolean): "light" | "dark"; // unknown stored -> follows prefersDark
export const THEME_INIT_SCRIPT: string; // inline script: sets/removes class "dark" on <html> before paint from localStorage "masroof-theme"
```

- [ ] **Step 1: Write failing tests.** `chart-colors.test.ts`: both modes have exactly the four keys, every value matches `/^#[0-9a-f]{6}$/i`, light values equal the Global Constraints palette. `theme.test.ts`: `resolveTheme("dark", false) === "dark"`, `resolveTheme("light", true) === "light"`, `resolveTheme(null, true) === "dark"`, `resolveTheme("garbage", false) === "light"`.
- [ ] **Step 2:** Run `pnpm -C frontend test chart-colors theme`. Expected: FAIL.
- [ ] **Step 3:** Implement both modules. Pick dark chart values by lightening each light colour until the dark run of the validator passes against the dark surface. Run it for both modes and paste the output into the commit body:
  `node <dataviz skill dir>/scripts/validate_palette.js "<4 hex>" --mode dark` (the skill dir is listed in the dataviz skill's base-directory line). All checks must PASS except the documented amber contrast WARN.
- [ ] **Step 4:** Rework `globals.css`: replace the neutral shadcn `.dark` block with a branded dark set (deep green-black ground, same semantic token names), replace `--fixed`/`--variable`/`--chart-1..5` with the validated values per mode, add `--surface-raised`, `--tab-height` (64px) and `--shadow-1/2` elevation tokens, and a `.dark` variant for every colour token. Keep existing token names so current components still compile. Keep the existing `prefers-reduced-motion` block.
- [ ] **Step 5:** Implement `ThemeToggle.tsx` (client, 44px button, cycles light, dark, system, `aria-label` from i18n keys `themeLight`, `themeDark`, `themeSystem` added in both languages). Do not mount it yet (Task 5 does).
- [ ] **Step 6:** Run `pnpm -C frontend test && pnpm -C frontend typecheck`. Expected: PASS.
- [ ] **Step 7:** Commit: `feat(ui): brand tokens, validated chart palette, dark theme`.

---

### Task 3: Logo and brand assets (two stages, user picks)

**Files:**
- Create: `frontend/public/brand/candidates/{a,b,c}.svg`, `frontend/src/components/Logo.tsx`, `frontend/src/app/icon.svg`, `frontend/public/icons/{icon-192.png,icon-512.png,maskable-512.png,apple-touch-icon.png}`, `frontend/public/og.png`, `frontend/scripts/build-icons.mjs`
- Modify: delete `frontend/src/app/favicon.ico` after `icon.svg` works.

**Interfaces:**
- Produces: `Logo({ variant: "mark" | "full"; className?: string })`: SVG using `currentColor` for the mark's ink and the primary token for the coin, so it follows light and dark. `build-icons.mjs` renders PNGs from the chosen SVG with `sharp` (allowed in `pnpm-workspace.yaml`).

- [ ] **Step 1: Produce three candidate marks** as 64x64-viewBox SVGs, all built on the م letterform with a closed loop read as a coin and a small upward tick: (a) one-stroke geometric, (b) filled coin with م cut out, (c) ledger-line underline variant. Each must stay recognisable at 16px and in one colour. Use the `design` skill's logo guidance for the drawing; no raster, no emoji, no text outlines of third-party fonts.
- [ ] **Step 2: STOP.** Report the three file paths and a one-line description each. A subagent cannot ask the user: the controller shows them and gets the pick before Step 3.
- [ ] **Step 3:** With the chosen mark, build `Logo.tsx` (mark alone, and mark plus wordmark "مصروف" and "Masroof" in IBM Plex Sans Arabic 700), `icon.svg`, and `build-icons.mjs`. The maskable icon keeps the mark inside the central 80% safe zone on a solid green ground. Run `node frontend/scripts/build-icons.mjs`. Expected: the four PNGs and `og.png` (1200x630: mark, wordmark, Arabic tagline) exist.
- [ ] **Step 4:** Remove `favicon.ico`; check the tab icon in the browser pane. Run `pnpm -C frontend typecheck && pnpm -C frontend lint`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(brand): logo, icons, og image`.

---

### Task 4: Route groups, public paths, root layout

**Files:**
- Create: `frontend/src/lib/public-paths.ts`, `frontend/src/lib/public-paths.test.ts`, `frontend/src/lib/lang.ts`, `frontend/src/app/(app)/layout.tsx`, `frontend/src/app/(marketing)/layout.tsx`
- Move: `app/{dashboard,goals,insights,ledger,setup,add,chat}` into `app/(app)/`; `app/login` and `app/page.tsx` into `app/(marketing)/` (login) and `app/(marketing)/page.tsx` (landing placeholder for now).
- Modify: `frontend/src/proxy.ts`, `frontend/src/proxy.test.ts`, `frontend/src/app/layout.tsx`

**Interfaces:**
- Produces:

```ts
// public-paths.ts
export function isPublicPath(pathname: string): boolean; // true for "/", "/login", "/offline", "/manifest.webmanifest", "/sw.js"; false for everything else
// lang.ts
export async function resolveLang(): Promise<Lang>; // signed-in profile language, else cookie "masroof-lang", else "ar". Never throws when signed out.
```

- [ ] **Step 1: Write failing tests.** `public-paths.test.ts`: the five public paths true; `/dashboard`, `/ask`, `/api/entries`, `/login/x` false. `proxy.test.ts` additions: signed-out `/` passes through (no redirect); signed-out `/dashboard` redirects to `/login`; signed-in `/` redirects to `/dashboard`; signed-in `/login` redirects to `/dashboard`; `/api/*` unchanged (still rewritten with Bearer, still 401-able).
- [ ] **Step 2:** Run `pnpm -C frontend test public-paths proxy`. Expected: FAIL.
- [ ] **Step 3:** Implement `isPublicPath` and update `proxy.ts` to use it for the signed-out branch and to redirect signed-in `/` and `/login` to `/dashboard`. Keep the cookie-refresh behaviour byte for byte.
- [ ] **Step 4:** Implement `lang.ts` (reuse `loadProfile` from `lib/profile.ts` inside a try/catch for the signed-out case, then read the cookie). Slim `app/layout.tsx` to: fonts, `<html lang dir>` from `resolveLang()`, `THEME_INIT_SCRIPT`, skip link, `Toaster`. Move profile loading, NavBar and the `<main>` wrapper into `(app)/layout.tsx`; `(marketing)/layout.tsx` gets a simple header and footer placeholder.
- [ ] **Step 5:** Move the page folders (use `git mv` so history follows). Fix import paths if any are relative.
- [ ] **Step 6:** Run `pnpm -C frontend typecheck && pnpm -C frontend test && pnpm -C frontend build`. Expected: PASS and every old URL still builds.
- [ ] **Step 7:** Commit: `refactor(frontend): marketing and app route groups, public paths`.

---

### Task 5: App shell (top bar, tab bar, sidebar)

**Files:**
- Create: `frontend/src/lib/nav.ts`, `frontend/src/lib/nav.test.ts`, `frontend/src/components/shell/{AppShell,TopBar,TabBar,Sidebar}.tsx`
- Modify: `frontend/src/app/(app)/layout.tsx`; delete `frontend/src/components/NavBar.tsx` and its use.

**Interfaces:**
- Produces:

```ts
export type NavItem = { href: string; labelKey: DictKey; icon: LucideIcon; primary?: true };
export const TAB_ITEMS: NavItem[];      // exactly 4: /dashboard, /ask (primary), /insights, /goals
export const SIDEBAR_ITEMS: NavItem[];  // TAB_ITEMS plus /ledger and /setup
export function isActive(pathname: string, href: string): boolean; // exact or child path; "/dashboard" is not active on "/dashboardx"
```

- [ ] **Step 1: Write failing tests** in `nav.test.ts`: `TAB_ITEMS.length === 4`; the Ask item is the only one with `primary`; `SIDEBAR_ITEMS` contains every tab href plus `/ledger` and `/setup`; `isActive("/ledger/2", "/ledger") === true`; `isActive("/dashboardx", "/dashboard") === false`.
- [ ] **Step 2:** Run `pnpm -C frontend test nav`. Expected: FAIL.
- [ ] **Step 3:** Implement `nav.ts`, add i18n keys (`navHome`, `navAsk`, `navInsights`, `navGoals`, `navLedger`, `navSettings`, `signOut`) in both languages.
- [ ] **Step 4:** Build the shell: `TabBar` fixed bottom below 1024px (labels always visible, active state by colour plus weight plus indicator, raised centre Ask button, `padding-bottom: env(safe-area-inset-bottom)`, `aria-current="page"`); `Sidebar` from 1024px; `TopBar` with `Logo`, cycle chip slot, `ThemeToggle`, language toggle, sign-out (full navigation to `/auth/signout`, as `NavBar` does today). `AppShell` reserves bottom padding equal to `--tab-height` plus the inset so content is never covered, and moves focus to `#main` on route change. Before setup (no profile) show only the logo.
- [ ] **Step 5:** Run `pnpm -C frontend test && pnpm -C frontend typecheck && pnpm -C frontend lint`. Expected: PASS.
- [ ] **Step 6:** Verify in the browser pane at 375px, 768px and 1280px, Arabic and English: tab bar, sidebar, no content hidden behind the bar, keyboard Tab order matches visual order.
- [ ] **Step 7:** Commit: `feat(ui): app shell with tab bar and sidebar`.

---

### Task 6: PWA (manifest, install prompt, offline shell)

**Files:**
- Create: `frontend/src/app/manifest.ts`, `frontend/public/sw.js`, `frontend/src/components/pwa/{RegisterSW,InstallPrompt}.tsx`, `frontend/src/app/offline/page.tsx`, `frontend/src/lib/sw-policy.ts`, `frontend/src/lib/sw-policy.test.ts`
- Modify: `frontend/src/app/(app)/layout.tsx` (mount `RegisterSW`), `frontend/src/app/(app)/dashboard/page.tsx` and `setup` page (mount `InstallPrompt`)

**Interfaces:**
- Produces:

```ts
// sw-policy.ts: pure decision shared by tests; sw.js re-implements the same rule (note the file in a comment at the top of sw.js)
export function shouldCache(url: URL, method: string): boolean; // true only for GET of "/offline", "/_next/static/*", "/icons/*", "/brand/*"; false for "/api/*" and every page
```

- [ ] **Step 1: Read** `frontend/node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md` and `.../metadata/manifest.md`.
- [ ] **Step 2: Write failing tests** in `sw-policy.test.ts`: `/api/dashboard` false; `/dashboard` false; `/offline` true; `/_next/static/x.js` true; `/icons/icon-192.png` true; POST to `/offline` false.
- [ ] **Step 3:** Run `pnpm -C frontend test sw-policy`. Expected: FAIL.
- [ ] **Step 4:** Implement `sw-policy.ts`, `manifest.ts` (`name` Masroof, `short_name` مصروف, `start_url: "/dashboard"`, `display: "standalone"`, `lang: "ar"`, `dir: "rtl"`, theme and background from tokens, icons 192, 512, maskable, apple touch via metadata), and `public/sw.js`: precache `/offline` and the icons; for navigations go network-first and fall back to `/offline`; `shouldCache` rule for everything else; bump a `CACHE_VERSION` constant on change and delete old caches on activate. `RegisterSW` registers with `updateViaCache: "none"` only in production.
- [ ] **Step 5:** `InstallPrompt`: listens for `beforeinstallprompt`, shows a dismissible card (dismissal remembered in `localStorage`), and on iOS Safari shows the "Share, Add to Home Screen" hint instead. Add `/offline` page (static, i18n, logo, retry button).
- [ ] **Step 6:** Run `pnpm -C frontend build && pnpm -C frontend start`. In the browser pane check: DevTools Application shows the manifest with no errors and the app is installable. Then sign out, go offline, reload `/dashboard`: it must show `/offline`, with no dashboard data visible and no `/api` entries in Cache Storage.
- [ ] **Step 7:** Commit: `feat(pwa): manifest, offline shell, install prompt`.

---

### Task 7: Chart foundation

**Files:**
- Modify: `frontend/package.json` (add `recharts`)
- Create: `frontend/src/components/ui/chart.tsx` (via `pnpm dlx shadcn@latest add chart` in `frontend/`), `frontend/src/components/charts/{ChartFrame,Sparkline}.tsx`, `frontend/src/lib/chart-data.ts`, `frontend/src/lib/chart-data.test.ts`, `frontend/src/lib/chart-format.ts`, `frontend/src/lib/chart-format.test.ts`
- Modify: `frontend/src/lib/dashboard.ts` (add `DashboardDto` type)

**Interfaces:**
- Consumes: `DailySeries`, `CyclePoint` (Task 1), `CategoryTotal` from `@masroof/domain/aggregates`.
- Produces:

```ts
// lib/dashboard.ts
export type DashboardDto = { today: string; cycle: Cycle; safeToSpend: SafeToSpend; categoryTotals: CategoryTotal[]; ledgerRows: LedgerRow[]; daily: DailySeries; history: CyclePoint[] };
// lib/chart-data.ts (all values stay in piasters)
export type SpendPoint = { day: number; spend: number; income: number; projected: number | null };
export function spendVsIncome(daily: DailySeries, income: Piasters): SpendPoint[]; // one point per day 1..lengthDays; projected only on the dashed tail from today to run-out day
export type CycleBar = { label: string; fixed: Piasters; variable: Piasters; current: boolean };
export function cycleBars(history: CyclePoint[], lang: Lang): CycleBar[];
export type CategoryBar = { key: string; label: string; total: Piasters; other?: true };
export function categoryBars(totals: CategoryTotal[], lang: Lang, max?: number): CategoryBar[]; // max defaults to 6; the remainder folds into one "Other" bar; order descending, Other last
// lib/chart-format.ts
export function compactMoney(p: Piasters, lang: Lang): string; // 1250000 -> "12.5K" / Arabic digits in ar; never a float artefact like 12.500000001
export function chartSummary(kind: "spend" | "fixedVariable" | "categories", data: unknown, lang: Lang): string; // one-sentence screen-reader summary
```

`ChartFrame({ title, summary, table, children, empty? })`: card with title, the summary as `aria-describedby` text, a "view as table" toggle that swaps `children` for `table` (a real `<table>` with headers), and an empty-state slot shown when `empty` is true.

- [ ] **Step 1: Write failing tests.**
  - `chart-data.test.ts`: `spendVsIncome` returns `lengthDays` points, `spend` is flat after today, `projected` is null before today and on null run-out; empty `daily` gives all-zero points without `NaN`. `categoryBars` with 9 categories returns 7 bars (6 plus one `other`) whose totals sum to the input sum; with 3 categories no `other`. `cycleBars` marks exactly one `current`.
  - `chart-format.test.ts`: `compactMoney(1250000, "en") === "12.5K"`; `compactMoney(1250000, "ar")` contains Arabic-Indic digits and no Latin digit; `compactMoney(0, "en") === "0"`.
- [ ] **Step 2:** Run `pnpm -C frontend test chart-data chart-format`. Expected: FAIL.
- [ ] **Step 3:** Add Recharts and the shadcn chart component: `pnpm -C frontend add recharts`, then in `frontend/` run `pnpm dlx shadcn@latest add chart`. Implement the three libs and `ChartFrame`/`Sparkline` (`Sparkline` is a bare 2px line, no axes, `aria-hidden`, colour from `CHART_COLORS` via CSS variables so it follows the theme). Add the `DashboardDto` type and use it in the dashboard page in Task 8.
- [ ] **Step 4:** Run `pnpm -C frontend test && pnpm -C frontend typecheck && pnpm -C frontend lint`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(charts): recharts foundation, chart data mappers, frame`.

---

### Task 8: Dashboard page

**Files:**
- Create: `frontend/src/components/dashboard/{SafeToSpendHero,KpiTile,SpendVsIncomeChart,CycleBarsChart,CategoryBarsChart,RecentLedger}.tsx`
- Modify: `frontend/src/app/(app)/dashboard/page.tsx`; delete `SafeToSpendCard.tsx`, `FixedVariableBar.tsx`, `CategoryTotals.tsx` once unused (keep `Ledger.tsx`, used by `/ledger`).

**Interfaces:**
- Consumes: `DashboardDto`, the Task 7 mappers, `Logo`/tokens, `ChartFrame`, `Sparkline`.
- Produces: `/dashboard` per spec section 5, in this order on mobile: hero tile with the day figure and burn sparkline; four KPI tiles (income, fixed, variable spent, available) each with a 6-cycle sparkline from `history`; spend-vs-income area chart (income as a thin reference line, today marker, dashed amber projection with a visible "runs out on day N" label); fixed-vs-variable stacked bar per cycle (2px gaps, current cycle emphasised, legend shown); category horizontal bars (sorted, direct value labels); recent ledger (last 8 rows) and the top finding card with links to `/ledger` and `/insights`. Desktop: two-column grid from 1024px. Entrance stagger 40ms, off under reduced motion.

- [ ] **Step 1:** Build the components against `DashboardDto`; every chart sits in `ChartFrame` with its summary and table view; RTL: pass `reversed` to the x-axis and flip tooltip alignment when `lang === "ar"`; all numbers through `formatMoney`/`compactMoney`/`localDigits`.
- [ ] **Step 2:** Assemble the page from `backendFetch<DashboardDto>("/api/dashboard?today=...")`. Fetch the top finding from the existing findings endpoint already used by `/insights` (reuse its fetch helper in `lib/insights.ts`).
- [ ] **Step 3:** Seed Karim with `pnpm -C backend db:seed` (see `README.md` "Auth setup and seed steps") and start both servers with the `preview_start` tool (configurations in `.claude/launch.json`). Verify in the browser pane: all charts render with Karim's data, tooltips work by hover, tap and keyboard, the table toggle works, console has no errors.
- [ ] **Step 4:** Verify the empty path: sign in as a brand-new user (setup only, no entries). Every chart shows its empty state, no `NaN` in the DOM text (`document.body.innerText.includes("NaN") === false`).
- [ ] **Step 5:** Verify at 375px and 1280px, Arabic RTL and English LTR, light and dark, and with reduced motion on. Screenshot each for the PR.
- [ ] **Step 6:** Run `pnpm -C frontend test && pnpm -C frontend typecheck && pnpm -C frontend lint && pnpm -C frontend build`. Expected: PASS.
- [ ] **Step 7:** Commit: `feat(dashboard): chart dashboard with safe-to-spend hero`.

---

### Task 9: Ask page (merge Add and Chat)

**Files:**
- Create: `frontend/src/app/(app)/ask/page.tsx`, `frontend/src/components/ask/{AskView,Composer,SaveCard,ManualEntrySheet,ExamplePrompts}.tsx`, `frontend/src/lib/ask.ts`, `frontend/src/lib/ask.test.ts`
- Modify: `frontend/src/components/ConfirmCard.tsx` (compact variant, saved-and-undo state), `frontend/src/lib/i18n.ts`
- Replace with redirects: `app/(app)/add/page.tsx` and `app/(app)/chat/page.tsx` call `redirect("/ask")`. Delete `ChatThread.tsx` and `AddView.tsx` after `AskView` covers them. Keep `lib/chat.ts`, `lib/drafts.ts`, `Recorder.tsx` and `EvidenceChips.tsx`.

**Interfaces:**
- Consumes: `/api/agent` (history in, `{ text, evidenceIds, drafts? }` out), `/api/parse` (audio or text to drafts), `/api/entries` (POST batch, DELETE soft delete, PATCH restore), `buildHistory`, `ConfirmCard` save and undo logic, `Recorder`.
- Produces:

```ts
// lib/ask.ts
export type SaveCardState = "open" | "saving" | "saved" | "undone";
export function nextSaveState(s: SaveCardState, ev: "tap" | "ok" | "fail" | "undo" | "undoOk"): SaveCardState; // "tap" while saving is ignored (stays "saving"); "fail" returns to "open"
export const EXAMPLE_PROMPT_KEYS: readonly ["askExample1", "askExample2", "askExample3"];
```

- [ ] **Step 1: Write failing tests** in `ask.test.ts`: `nextSaveState("open","tap") === "saving"`; `nextSaveState("saving","tap") === "saving"` (double tap ignored); `nextSaveState("saving","ok") === "saved"`; `nextSaveState("saving","fail") === "open"`; `nextSaveState("saved","undo") === "saved"` until `"undoOk"` gives `"undone"`; `"undone"` is terminal.
- [ ] **Step 2:** Run `pnpm -C frontend test ask`. Expected: FAIL.
- [ ] **Step 3:** Implement `ask.ts`, add i18n keys (`askTitle`, `askPlaceholder`, `askSave`, `askSavedN`, `askUndo`, `askManual`, `askExample1..3`, mic and error strings) in both languages. Reuse the existing `chatErr*` error keys and `errorKey` mapping.
- [ ] **Step 4:** Build `AskView` (thread, typing indicator, scroll-to-end, history built with `buildHistory`, failed answers marked `failed` and never sent back, the same in-flight guard as `ChatThread`) and `Composer` (multiline text, mic using `Recorder`'s existing recording callback, send; 44px targets; pinned above the tab bar using `--tab-height`; mic permission denied shows a one-line message and keeps typing available). `SaveCard` drives `ConfirmCard` through `nextSaveState`: one primary Save button, flagged fields outlined amber with the reason, inline edit of a row, collapses to "Saved N entries" with Undo that calls the existing soft-delete. Answers with `evidenceIds` keep `EvidenceChips`. `ManualEntrySheet` hosts the existing form path from `AddView` as a sheet opened by an "Add manually" link. Voice and typed text both go through `/api/parse` (voice) or `/api/agent` (text), exactly as `AddView` and `ChatThread` do today.
- [ ] **Step 5:** Replace `/add` and `/chat` with redirects; remove dead components; fix `Ledger`/dashboard "add" links to `/ask`.
- [ ] **Step 6:** Verify in the browser pane with the seeded app: type "I paid 250 for fuel and 120 at the supermarket", see one card with two rows, tap Save twice quickly (exactly 2 new rows in `/ledger`), tap Undo (rows gone from the dashboard totals), ask "can I afford a 3,000 EGP phone?" (answer with figures and evidence chips), ask for stock advice (refusal). Deny mic permission: typing still works. Repeat once in Arabic with Arabic-Indic digits.
- [ ] **Step 7:** Run `pnpm -C frontend test && pnpm -C frontend typecheck && pnpm -C frontend lint && pnpm -C frontend build`. Expected: PASS.
- [ ] **Step 8:** Commit: `feat(ask): merged chat and add with one-tap confirm`.

---

### Task 10: Restyle Insights, Goals, Ledger

**Files:**
- Modify: `frontend/src/app/(app)/{insights,goals,ledger}/page.tsx`, `frontend/src/components/{FindingCard,GoalCard,Ledger}.tsx`
- Create: `frontend/src/components/ProgressRing.tsx`, `frontend/src/lib/ledger-filter.ts`, `frontend/src/lib/ledger-filter.test.ts`

**Interfaces:**
- Produces:

```ts
export type LedgerFilter = { query: string; type: "all" | "income" | "expense"; nature: "all" | "fixed" | "variable" };
export function filterRows(rows: LedgerRow[], f: LedgerFilter): LedgerRow[]; // query matches merchantNorm, note, nameAr, nameEn, case-insensitively, after normalising Arabic-Indic digits
export function progressPercent(saved: Piasters, target: Piasters): number; // 0..100 integer, 0 when target is 0
```

- [ ] **Step 1: Write failing tests** in `ledger-filter.test.ts`: query "fuel" matches by note and by `nameEn`; query "٢٥٠" matches a row noted "250"; `type: "income"` returns only income rows; empty filter returns all rows in the same order; `progressPercent(500, 1000) === 50`, `progressPercent(2000, 1000) === 100`, `progressPercent(0, 0) === 0`.
- [ ] **Step 2:** Run `pnpm -C frontend test ledger-filter`. Expected: FAIL.
- [ ] **Step 3:** Implement the two functions. Restyle the three pages with the new tokens and card elevation, add `ProgressRing` (SVG, role `img` with a text label) to `GoalCard`, a confidence badge with icon plus text (not colour alone) on `FindingCard`, and a filter bar (search field, type and nature chips) above `Ledger` with `aria-live="polite"` result count. Keep all existing actions (accept, dismiss, snooze, not helpful, delete with undo).
- [ ] **Step 4:** Run `pnpm -C frontend test && pnpm -C frontend typecheck && pnpm -C frontend lint`. Expected: PASS. Check the three pages in the browser pane at 375px and 1280px in both languages and themes.
- [ ] **Step 5:** Commit: `feat(ui): restyle insights, goals, ledger with filters and progress ring`.

---

### Task 11: Marketing site and login

**Files:**
- Create: `frontend/src/lib/marketing-copy.ts`, `frontend/src/lib/marketing-copy.test.ts`, `frontend/src/app/lang/route.ts`, `frontend/src/components/marketing/{Header,Footer,Hero,HowItWorks,PhoneFrame,PatternCoachBlock,TrustBlock}.tsx`
- Modify: `frontend/src/app/(marketing)/page.tsx`, `frontend/src/app/(marketing)/layout.tsx`, `frontend/src/app/(marketing)/login/page.tsx`, `frontend/src/components/LoginForm.tsx`, `frontend/src/lib/public-paths.ts` (add `/lang`), root `layout.tsx` metadata

**Interfaces:**
- Produces: `marketingCopy(lang: Lang): MarketingCopy` where both languages return the same keys (test asserts equal key sets and no empty strings). `GET /lang?to=ar|en&next=/path` sets the `masroof-lang` cookie (`SameSite=Lax`, one year) and redirects to `next` only when it starts with `/` and not `//` (open-redirect guard).

- [ ] **Step 1: Write failing tests.** `marketing-copy.test.ts`: equal key sets, no empty string in either language, no digit-only metric claims (no string matches `/\d+%|\d+ users|\d+ مستخدم/`). Add a test for the `/lang` redirect guard as an exported `safeNext(next: string | null): string` helper: `"/dashboard"` returns itself; `"//evil.com"`, `"https://evil.com"`, `null` and `""` return `"/"`.
- [ ] **Step 2:** Run `pnpm -C frontend test marketing-copy lang`. Expected: FAIL.
- [ ] **Step 3:** Implement copy and the route. Sections per spec section 3: hero (headline "say what you spent, know what is safe today" in both languages, CTA to `/login`, `PhoneFrame` with a static Ask mock labelled as an example), three steps (say it, tap Save, see today's number), a dashboard shot built from real chart components with clearly labelled example data, a Pattern Coach block with one example finding, trust block (numbers calculated by code, nothing saved without a tap, nothing sent anywhere), footer. No pricing, no testimonials, no invented metrics. Marketing pages ship without any Recharts import except the example shot, loaded with `next/dynamic` below the fold.
- [ ] **Step 4:** Restyle login with `Logo` and the token set; keep the email one-time-code flow and `auth-actions` unchanged. Add metadata (title, description in Arabic and English, `openGraph.images: ["/og.png"]`).
- [ ] **Step 5:** Run `pnpm -C frontend test && pnpm -C frontend typecheck && pnpm -C frontend lint && pnpm -C frontend build`. Expected: PASS; the build output shows `/` as static or cached and no Recharts in the `/` route's first-load JS beyond the dynamic chunk.
- [ ] **Step 6:** Verify in the browser pane signed out at 375px and 1280px in both languages and themes; the language toggle sticks across reloads; the CTA reaches `/login`; signed in, `/` lands on `/dashboard`.
- [ ] **Step 7:** Commit: `feat(marketing): landing page, login restyle, language toggle`.

---

### Task 12: Final verification and docs

**Files:**
- Modify: `README.md` (frontend structure, PWA install notes), `docs/ROADMAP-platform.md` (Phase 5: tick manifest, offline shell, install prompt; leave push unticked)

- [ ] **Step 1:** Run `pnpm test && pnpm typecheck && pnpm lint && pnpm build` from the repo root. Expected: all PASS.
- [ ] **Step 2:** Accessibility pass using the `design:accessibility-review` skill on `/`, `/dashboard`, `/ask`: contrast 4.5:1 text in both themes, visible focus not hidden by the tab bar, keyboard-only walk through Ask (type, Save, Undo), reduced motion, 200% text zoom without breakage. Fix findings.
- [ ] **Step 3:** Run Lighthouse (PWA installable, accessibility, performance) against `pnpm -C frontend start` in the browser pane; record scores. Fix installability failures; record, do not chase, performance numbers below target.
- [ ] **Step 4:** Re-run the dark-mode chart palette validator and paste light and dark results into the PR description.
- [ ] **Step 5:** Update the two docs. Commit: `docs: frontend redesign notes and roadmap status`.
- [ ] **Step 6:** Use `superpowers:verification-before-completion`, then `superpowers:finishing-a-development-branch`.
