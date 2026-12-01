# Daftar Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reskin the Masroof frontend as an old account ledger ("دفتر قديم") with ink, pen, stamp and page-turn motion, a page-turning notebook loader, an animated theme switch, and redesigned landing, login and dashboard.

**Architecture:** Tokens and paper utilities live in `globals.css`; every visual decision flows from them. Behaviour that can be wrong (OTP input, page-header numbers, safe-to-spend state, nav direction, reveal geometry, reduced-motion variants) is pure TypeScript in `src/lib/` with node tests, following the existing `nextSaveState` pattern. Components in `src/components/motion/` wrap Framer Motion (`motion` package, `LazyMotion` + `domAnimation`); route page-turns and the loader reveal use React 19.3 `<ViewTransition>` with Next 16 `Link transitionTypes`.

**Tech Stack:** Next.js 16.4.6 App Router, React 19.3, Tailwind 4, shadcn/base-ui, `motion` (Framer Motion), Recharts 3, Vitest 5 (node environment), pnpm 11.

**Spec:** `docs/superpowers/specs/2026-12-02-daftar-redesign-design.md` (reference prototype: https://claude.ai/artifact/Q8oB2y5ApJ7aspvVxwisyG, version 2). Executors read the spec first; this plan does not repeat its visual descriptions.

## Global Constraints

- Read `frontend/node_modules/next/dist/docs/01-app/02-guides/view-transitions.md` and `03-api-reference/02-components/link.md` (`transitionTypes`) before Tasks 4–5; `AGENTS.md` says Next 16 APIs differ from training data.
- No change to `/api/*`, `packages/domain`, auth server actions (`lib/auth-actions.ts`), `proxy.ts`, or Ask/Save behaviour.
- Money: integer piasters, formatted only by `formatMoney`; every money value uses `.num` (tabular numerals, Plex).
- Aref Ruqaa only for short decorative accents; never body text, labels, inputs, or money.
- Animate only `transform`, `opacity`, `clip-path`, SVG `pathLength`/`stroke-dashoffset`. No `will-change` left on idle elements.
- `prefers-reduced-motion`: every motion component renders its final state; loops stop. Theme and route transitions become instant.
- Text contrast ≥ 4.5:1 on paper in both themes; problem-section unlit words ≥ 3:1.
- Touch targets ≥ 44px; visible focus; colour never the only signal (hatch vs solid in charts).
- RTL first; every directional motion mirrors in LTR.
- `(app)` client JS grows ≤ ~35KB gzip; marketing motion components are never imported from `(app)`.
- No artificial delays: the loader shows only while data loads.
- Each task ends green on: `pnpm --filter masroof-frontend typecheck && pnpm --filter masroof-frontend lint && pnpm --filter masroof-frontend test`.

## Review Focus

- **Overspent or zero safe-to-spend** (`reason: "overspent"` or `safePerDay === 0`): stamp-colour number with "تجاوزت" stamp, never a green circled figure. Test in Task 6.
- **OTP autofill/paste shapes**: SMS/email autofill dropping all six digits into the first cell, pasted `"123 456"` / `"123-456"`, more than 6 digits, letters. Expect digits-only, first six, focus on the last filled cell, submit once. Test in Task 7.
- **Cycle that spans two months or is 28/31 days long**: header names the cycle-start month and shows "page d of L" with L = real cycle length. Test in Task 6.
- **English (LTR)**: ink reveals from the left and page turns mirror; RTL never leaks into LTR. Test in Task 2.
- **Rapid theme toggles / navigation during a running transition**: second click must not throw or leave a half-revealed page; skip the animation if one is running. Test in Task 4.

---

### Task 1: Ledger tokens, fonts and paper utilities

**Files:**
- Modify: `frontend/src/app/globals.css` (`:root`, `.dark`, `@theme inline`, add utilities)
- Modify: `frontend/src/app/layout.tsx` (fonts, `viewport.themeColor`)
- Modify: `frontend/src/lib/chart-colors.ts`, `frontend/src/lib/chart-colors.test.ts` (new chart slots; re-run `validate_palette.js` as the first spec did and keep its result in the test)
- Create: `frontend/src/lib/contrast.ts`
- Test: `frontend/src/lib/contrast.test.ts`

**Interfaces:**
- Produces: CSS custom properties `--desk --paper --paper-2 --rule --margin --ink --ink-2 --pencil --green --green-soft --amber --stamp --note --note-ink --blue --cover --foil` (values from spec §1) mapped onto shadcn names (`--background`=paper, `--foreground`=ink, `--primary`=green, `--destructive`=margin, `--muted-foreground`=ink-2, `--card`=paper, `--border`=rule, `--chart-1`=green, `--chart-2`=blue, `--chart-3`=amber, `--chart-4`=stamp); Tailwind colours `bg-desk`, `text-ink-2`, `text-margin`, `bg-note`, etc.; font variables `--font-display` (Amiri 400/700, subsets `arabic`,`latin`), `--font-hand` (Aref Ruqaa 400/700, subset `arabic`); utilities `.sheet`, `.ruled`, `.grain`, `.foxing`, `.hatch`, `.font-display`, `.font-hand`.
- Produces: `contrastRatio(fg: string, bg: string): number` and `readTokens(css: string, block: ":root" | ".dark"): Record<string, string>`.

- [ ] **Step 1: Write the failing test** `contrast.test.ts`:
  - `contrastRatio("#000000", "#ffffff")` ≈ 21 (toBeCloseTo 1 decimal).
  - Reads `src/app/globals.css` with `fs`, and for both `:root` and `.dark` asserts `contrastRatio` ≥ 4.5 for `ink`, `ink-2`, `green`, `margin`, `amber`, `blue` on `paper`, and `note-ink` on `note`; ≥ 3 for `pencil` on `paper`.
- [ ] **Step 2: Run** `pnpm --filter masroof-frontend test contrast` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `contrast.ts` (WCAG relative luminance) and `readTokens` (regex over the named block's `--name: #hex;` pairs).
- [ ] **Step 4: Replace token values** in `globals.css` with spec §1; add the utilities, porting the prototype's ruled/margin gradients (32px baseline, margin on the inline-start side using logical properties or `:dir()`), the grain data-URI and foxing. Replace the existing reduced-motion block with one that also sets `animation-iteration-count: 1`. Load Amiri and Aref Ruqaa via `next/font/google` in `layout.tsx` with `display: "swap"`; set `viewport.themeColor` to `[{ media: "(prefers-color-scheme: light)", color: "#f4e9c8" }, { media: "(prefers-color-scheme: dark)", color: "#1d1910" }]`. Body background = desk.
- [ ] **Step 5: Run** the test — Expected: PASS. If a pair fails, adjust that token's lightness in `globals.css` (spec allows it) and note the change for the PR.
- [ ] **Step 6: Commit** `feat(ui): ledger paper tokens, Amiri and Ruqaa fonts`.

### Task 2: Motion foundation

**Files:**
- Modify: `frontend/package.json` (add `motion`)
- Create: `frontend/src/lib/motion.ts`, `frontend/src/lib/motion.test.ts`
- Create: `frontend/src/components/motion/MotionRoot.tsx`, `Ink.tsx`, `Pen.tsx`, `Stamp.tsx`, `Settle.tsx`, `CountUp.tsx`
- Modify: `frontend/src/app/layout.tsx` (wrap children in `MotionRoot`)
- Delete: `frontend/src/components/dashboard/Reveal.tsx` (replace its 2 call sites with `Settle` in Task 6)

**Interfaces:**
- Produces (pure, `lib/motion.ts`):
  - `type Dir = "rtl" | "ltr"`
  - `inkClip(dir: Dir, progress: 0 | 1): string` — rtl hidden = `"inset(-10% -2% -20% 100%)"`, ltr hidden = `"inset(-10% 100% -20% -2%)"`, shown = `"inset(-10% -2% -20% 0%)"` for both.
  - `variants(kind: "ink" | "pen" | "stamp" | "settle", opts: { dir: Dir; reduced: boolean }): { initial: object; animate: object }` — when `reduced`, `initial` deep-equals `animate`.
  - `countAt(to: number, p: number): number` — ease-out quart, `countAt(x, 0) === 0`, `countAt(x, 1) === x`, monotonic, integer result.
- Produces (components, all `"use client"`, all honour `useReducedMotion()`):
  - `MotionRoot({ children })`: `LazyMotion features={domAnimation} strict` + `MotionConfig reducedMotion="user"`.
  - `Ink({ as?, delay?, duration?, className, children })` — reads `dir` from `document.dir` via a hook `useDir(): Dir`.
  - `Pen({ d, delay?, duration?, className, ...svgPathProps })` — one `m.path` with `pathLength` 0→1.
  - `Stamp({ children, rotate = -9, delay?, className })` — scale 2.2→1, then calls `onLand?` for the thud.
  - `Settle({ i = 0, className, children })` — y 16→0, rotate ±1.5°, 70ms stagger by `i`.
  - `CountUp({ value, format, duration = 1100 })` — renders `format(value)` on the server and when reduced; animates via `countAt` only after mount and when in view (`useInView`, once).

- [ ] **Step 1: Write failing tests** in `motion.test.ts`: `inkClip` exact strings above for both dirs; for each kind, `variants(kind, {dir, reduced: true}).initial` toEqual `.animate`; `variants("ink", {dir:"ltr", reduced:false}).initial.clipPath === inkClip("ltr", 0)`; `countAt(31800, 0) === 0`, `countAt(31800, 1) === 31800`, `countAt(31800, .5) > 15900`.
- [ ] **Step 2: Run** `pnpm --filter masroof-frontend test motion` — Expected: FAIL.
- [ ] **Step 3: Install** `pnpm --filter masroof-frontend add motion` (pin the resolved version, no caret change beyond what pnpm writes).
- [ ] **Step 4: Implement** `lib/motion.ts`, then the six components using `m.*` from `motion/react-m` and `variants()`. Durations: ink 500–900ms, pen 600–1000ms, stamp 520ms with ease `[.5,0,.75,0]`, settle 600ms ease `[.22,1,.36,1]`.
- [ ] **Step 5: Run** tests — Expected: PASS. Run `pnpm --filter masroof-frontend build`; Expected: success.
- [ ] **Step 6: Commit** `feat(motion): ink, pen, stamp, settle and count-up primitives`.

### Task 3: Notebook loader

**Files:**
- Create: `frontend/src/components/NotebookLoader.tsx`
- Modify: `frontend/src/app/globals.css` (loader keyframes from the prototype: `leaf`, `scrib`, `dot`)
- Create: `frontend/src/app/(app)/loading.tsx`
- Modify: `frontend/src/lib/i18n.ts` (keys `loaderOpening`, `loaderFetching` in both languages: "بنفتح الدفتر" / "Opening your ledger", "بنجيب أرقام الشهر" / "Fetching this month's numbers")

**Interfaces:**
- Produces: `NotebookLoader({ label: string; size?: "sm" | "md" })` — server component, pure CSS; `role="status"`, `aria-live="polite"`, visible label text; under reduced motion shows the static open notebook (CSS `@media` only).
- Consumes: Task 1 tokens (`--cover`, `--paper`, `--rule`, `--margin`, `--green`, `--font-hand`).

- [ ] **Step 1: Add i18n keys**; the existing `i18n.test.ts` key-parity test must still pass — run `pnpm --filter masroof-frontend test i18n`, Expected: PASS.
- [ ] **Step 2: Implement** `NotebookLoader` (three leaves turning over the spine; leaf turns toward the inline-end side and mirrors in LTR via `[dir=ltr]` selector) and `loading.tsx` rendering it centred with `t.loaderFetching`, wrapped in `<ViewTransition exit="slide-down" default="none">` per the guide's Suspense reveal pattern. Add the guide's `slide-down`/`slide-up` view-transition CSS to `globals.css`.
- [ ] **Step 3: Verify manually** with `pnpm --filter masroof-frontend dev`, throttle network in devtools, open `/dashboard`: loader shows, then content slides up. Toggle reduced motion in devtools rendering panel: static notebook.
- [ ] **Step 4: Commit** `feat(ui): page-turning notebook loader for app routes`.

### Task 4: Animated theme switch

**Files:**
- Create: `frontend/src/lib/reveal.ts`, `frontend/src/lib/reveal.test.ts`
- Modify: `frontend/src/components/ThemeToggle.tsx`
- Modify: `frontend/src/app/globals.css` (`::view-transition-old(root)`, `::view-transition-new(root)` animation none; new above old)

**Interfaces:**
- Produces: `circleReveal(btn: { left: number; top: number; width: number; height: number }, vw: number, vh: number): { cx: number; cy: number; r: number }` — centre of the button, `r` = distance to the farthest viewport corner.
- Produces: `canAnimateTheme(doc: { startViewTransition?: unknown }, reduced: boolean, running: boolean): boolean`.

- [ ] **Step 1: Write failing tests**: button at `{left:0,top:0,width:40,height:40}` in 1000×800 → `{cx:20, cy:20, r:≈ Math.hypot(980,780)}`; button at bottom-right corner → r equals hypot to top-left; `canAnimateTheme({}, false, false) === false`; `canAnimateTheme({startViewTransition(){}} , true, false) === false`; `canAnimateTheme({startViewTransition(){}}, false, true) === false`; all true → `true`.
- [ ] **Step 2: Run** `pnpm --filter masroof-frontend test reveal` — Expected: FAIL.
- [ ] **Step 3: Implement** both functions; in `ThemeToggle.next()`, when `canAnimateTheme` is true wrap the existing class flip in `document.startViewTransition`, then on `.ready` animate `clipPath` from `circle(0px at cx cy)` to `circle(r at cx cy)` on `::view-transition-new(root)`, 700ms, ease `cubic-bezier(.65,0,.35,1)`. Track `running` in a ref cleared on `.finished`. Otherwise flip instantly (current behaviour).
- [ ] **Step 4: Run** tests — Expected: PASS. Manual: click toggle twice quickly — no console error, final theme matches the icon.
- [ ] **Step 5: Commit** `feat(ui): circular reveal theme switch`.

### Task 5: Shell restyle and page-turn navigation

**Files:**
- Modify: `frontend/src/lib/nav.ts`, `frontend/src/lib/nav.test.ts` (create if absent)
- Modify: `frontend/src/components/shell/AppShell.tsx`, `TabBar.tsx`, `Sidebar.tsx`, `TopBar.tsx`
- Modify: `frontend/src/app/globals.css` (`::view-transition-old(.turn-forward)` etc.)
- Modify: `frontend/src/components/ui/sonner.tsx` (paper-slip toast classes)

**Interfaces:**
- Produces: `navDirection(from: string, to: string): "turn-forward" | "turn-back" | null` — index by `SIDEBAR_ITEMS` order using `isActive`; null when either path is not a nav item or both are the same item.
- Produces: `AppShell` wraps `{children}` in `<ViewTransition default="none" enter={{ "turn-forward": "turn-in", "turn-back": "turn-in-back" }} exit={{ "turn-forward": "turn-out", "turn-back": "turn-out-back" }}>`; nav `Link`s pass `transitionTypes={[navDirection(pathname, href)]}` when non-null.

- [ ] **Step 1: Write failing tests**: `navDirection("/dashboard", "/insights") === "turn-forward"`, reverse is `"turn-back"`, `navDirection("/dashboard", "/dashboard") === null`, `navDirection("/ledger?x=1", "/dashboard")` uses the ledger item, unknown path → null.
- [ ] **Step 2: Run** `pnpm --filter masroof-frontend test nav` — Expected: FAIL.
- [ ] **Step 3: Implement** `navDirection`; the page-turn CSS from the prototype (`turn-out`: rotateY 75° around the inline-start spine edge, 700ms; `turn-in`: from translateX(-2%) scale(.985) opacity .3), mirrored for `-back` and for `[dir=ltr]`, disabled under reduced motion.
- [ ] **Step 4: Restyle shell**: desk background, content in `.sheet .ruled .grain`; TabBar as a `paper-2` strip, active indicator = Task 2 `Pen` underline animated between tabs with `m.span layoutId="tab-ul"` (spring), Ask stays the raised centre button in green ink; Sidebar as a notebook edge with index-tab items (exact look is the builder's call). Labels, routes and `aria-current` unchanged.
- [ ] **Step 5: Run** tests, typecheck, lint — Expected: PASS. Manual: tab taps turn the page forward/back; browser back reverses; Save in Ask (`router.refresh()`) does not turn.
- [ ] **Step 6: Commit** `feat(shell): ledger shell, pen tab indicator, page-turn navigation`.

### Task 6: Dashboard ledger page

**Files:**
- Create: `frontend/src/lib/ledger-page.ts`, `frontend/src/lib/ledger-page.test.ts`
- Modify: `frontend/src/app/(app)/dashboard/page.tsx`
- Modify: `frontend/src/components/SafeToSpendCard.tsx`, `dashboard/KpiTile.tsx`, `dashboard/SpendVsIncomeChart.tsx`, `dashboard/CycleBarsChart.tsx`, `dashboard/CategoryBarsChart.tsx`, `dashboard/RecentLedger.tsx`, `dashboard/TopInsight.tsx`, `charts/ChartFrame.tsx`, `charts/Sparkline.tsx`
- Modify: `frontend/src/lib/i18n.ts` (keys: `ledgerOf` "دفتر {month}"/"{month} ledger", `pageOf` "صفحة {d} من {n}"/"Page {d} of {n}", `daysLeftNote` "فاضل {n} يوم"/"{n} days left", `overStamp` "تجاوزت"/"Over", `emptyLedger` "الدفتر لسه فاضي"/"Your ledger is still empty", `pageTotal` "إجمالي الصفحة"/"Page total", `runOutHere` "هنا تخلص · يوم {d}"/"Runs out · day {d}")

**Interfaces:**
- Produces: `ledgerPageHeader(cycle: { start: string; end: string }, today: string, lang: Lang): { title: string; page: number; of: number }` — `page` = days from `start` to `today` inclusive, clamped to `[1, of]`; `of` = days from `start` to `end` inclusive; title uses the month of `start` in `lang` (Intl, `ar-EG` / `en`).
- Produces: `safeState(s: SafeToSpend): "ok" | "zero" | "over"` — `"over"` when `reason === "overspent"`, `"zero"` when `safePerDay <= 0`, else `"ok"`.
- Produces: `hasHistory(data: DashboardDto): boolean` — false when the cycle has no entries and `history` has no past cycles (exact fields read from `lib/dashboard.ts`).
- Consumes: Task 2 `Ink`, `Pen`, `Stamp`, `Settle`, `CountUp`; Task 1 tokens and `.hatch`.

- [ ] **Step 1: Write failing tests**: cycle `2026-11-25`→`2026-12-24`, today `2026-12-13` → `{page: 19, of: 30}`, title contains "نوفمبر" for `ar` and "November" for `en`; a 28-day cycle → `of: 28`; today before start → `page: 1`; after end → `page: of`. `safeState` for ok, `safePerDay: 0`, and `reason: "overspent"` (build `SafeToSpend` fixtures with all fields).
- [ ] **Step 2: Run** `pnpm --filter masroof-frontend test ledger-page` — Expected: FAIL.
- [ ] **Step 3: Implement** `ledger-page.ts`.
- [ ] **Step 4: Rebuild the page** per spec §9 and §13: header (title, cycle range, `pageOf`, Ruqaa greeting, double rule); 12-column grid with hairline column rules from `lg`; `SafeToSpendCard` → Amiri green `CountUp` with `Pen` ellipse and Ruqaa `daysLeftNote` + arrow for `"ok"`, stamp-colour number with `Stamp` `overStamp` and the existing `overspentReason` line for `"over"`, plain number without circle for `"zero"`; `TopInsight` → taped sticky note in `Settle`, not rendered without a finding (safe tile spans the row); KPI row with rules and ink `Sparkline` drawn by `Pen`; charts on graph-paper background, actual = green, projection = amber dashed, run-out day circled + `runOutHere` label, fixed bars `.hatch` blue vs variable solid green, categories hatched with the top one solid; `RecentLedger` as the ledger table (red header rule, red column rules, item in Ruqaa, amount `.num`, `pageTotal` row with double rule); `hasHistory === false` → empty ledger page with one CTA to `/ask`. Keep every existing table view, tooltip and screen-reader summary.
- [ ] **Step 5: Run** tests, typecheck, lint — Expected: PASS. Manual at 375px and 1280px, ar/en, light/dark, with the Karim seed and with a fresh account.
- [ ] **Step 6: Commit** `feat(dashboard): ledger page with ink charts and edge states`.

### Task 7: Login as opening the notebook

**Files:**
- Create: `frontend/src/lib/otp.ts`, `frontend/src/lib/otp.test.ts`
- Create: `frontend/src/components/login/NotebookCover.tsx`, `login/Flyleaf.tsx`, `login/OtpCells.tsx`
- Modify: `frontend/src/components/LoginForm.tsx`, `frontend/src/app/(marketing)/login/page.tsx`
- Modify: `frontend/src/lib/i18n.ts` (keys `notebookOwner` "هذا الدفتر ملك:"/"This ledger belongs to:", `welcomeStamp` "أهلاً بيك"/"Welcome", `coverTitle` "دفتر مصروف"/"Masroof ledger", `coverSub` "حسابات الشهر"/"Monthly accounts")

**Interfaces:**
- Produces: `applyOtp(cells: string[], index: number, input: string): { cells: string[]; focus: number }` — strips non-digits; one digit fills `index`; several digits (paste or autofill into any cell) fill from `index` onward up to cell 5, extra digits dropped; `focus` = next empty cell or 5; empty input clears `index` and keeps focus there.
- Produces: `otpCode(cells: string[]): string | null` — the 6-digit string when all cells are filled, else null.
- Produces: `OtpCells({ value: string[]; onChange(cells: string[]): void; onComplete(code: string): void; disabled: boolean; labels: string[] })` — six `inputMode="numeric"` inputs, first has `autocomplete="one-time-code"`, `dir="ltr"`, backspace on empty moves back.
- Consumes: existing `sendLoginCode(email)`, `verifyLoginCode(email, code)` unchanged; Task 2 `Stamp`, `Pen`, `Ink`; Task 3 `NotebookLoader size="sm"` inside the busy button.

- [ ] **Step 1: Write failing tests**: `applyOtp(["","","","","",""], 0, "4")` → cells[0]="4", focus 1; `applyOtp(empty, 0, "123456")` → all filled, focus 5; `applyOtp(empty, 2, "98")` → cells[2]="9", cells[3]="8", focus 4; `applyOtp(empty, 0, "123-456")` and `"123 456"` → "123456"; `applyOtp(empty, 0, "12345678")` → first six; `applyOtp(empty, 0, "ab")` → unchanged, focus 0; `otpCode` null until full, then "123456".
- [ ] **Step 2: Run** `pnpm --filter masroof-frontend test otp` — Expected: FAIL.
- [ ] **Step 3: Implement** `otp.ts`.
- [ ] **Step 4: Rebuild login** per spec §8: `NotebookCover` (CSS rotateY on the inline-start spine, 1.5s, `pointer-events: none` once past 90°, not rendered under reduced motion); `Flyleaf` (mark drawn with `Pen`, owner line showing the email local part in Ruqaa, decorative example figure with `aria-hidden`); form page on ruled paper with the email underline input (typed value in Plex) and the code step sliding in from the inline-end side; `OtpCells` calls `onComplete` once — guard with the existing `busy` state so a double completion verifies once; wrong code clears cells, shakes, shows the existing error via `FieldError`; success shows `Stamp welcomeStamp`, then the existing `router.replace("/")` + `refresh()`.
- [ ] **Step 5: Run** tests, typecheck, lint — Expected: PASS. Manual: sign in with a real code on desktop and phone width, paste a code, try a wrong code, keyboard-only.
- [ ] **Step 6: Commit** `feat(login): notebook cover, flyleaf and ledger code cells`.

### Task 8: Landing page

**Files:**
- Modify: `frontend/src/lib/marketing-copy.ts` (new keys below, both languages; remove keys only used by deleted components)
- Create: `frontend/src/lib/words.ts`, `frontend/src/lib/words.test.ts`
- Create: `frontend/src/components/marketing/SpreadHero.tsx`, `ProblemWords.tsx`, `HowReceipt.tsx`, `FeatureSheets.tsx`, `TrustFootnotes.tsx`, `LastPage.tsx`
- Delete: `marketing/Hero.tsx`, `HowItWorks.tsx`, `DashboardShot.tsx`, `DashboardShotInner.tsx`, `PatternCoachBlock.tsx`, `PhoneFrame.tsx`, `TrustBlock.tsx`
- Modify: `marketing/Header.tsx`, `marketing/Footer.tsx`, `frontend/src/app/(marketing)/page.tsx`, `frontend/src/app/(marketing)/layout.tsx`

**Interfaces:**
- Produces: `litCount(progress: number, total: number): number` — `Math.round(clamp(progress, 0, 1) * total)`.
- Produces copy keys (Arabic from the prototype; English written to match): `kicker`, `headline1`, `headline2`, `headline3`, `lead`, `cta`, `ctaSecondary`, `ledgerCols` (3 labels joined by `|`), `ledgerRows` (example rows), `safeLabel`, `stampCode`, `marginNote`, `problem`, `problemKeys`, `howTitle`, `step{1,2,3}{Title,Body}`, `receiptTitle`, `receiptSaid`, `receiptSaved`, `featuresTitle`, `feat{1,2,3}{Big,Title,Body,Note}`, `trustTitle` (with ¹²³), `trust{1,2,3}{Title,Body}`, `lastTitle`, `lastBody`, `lastCta`, `signature`, `exampleLabel`.
- Consumes: Task 2 primitives (imported only from `components/marketing/*`).

- [ ] **Step 1: Write failing tests**: `litCount(-1, 10) === 0`, `litCount(.5, 10) === 5`, `litCount(2, 10) === 10`; in the existing marketing-copy test (or a new one), `ar` and `en` have identical key sets and no empty strings.
- [ ] **Step 2: Run** `pnpm --filter masroof-frontend test words marketing` — Expected: FAIL.
- [ ] **Step 3: Implement** `words.ts` and the copy.
- [ ] **Step 4: Build sections** per spec §7: `SpreadHero` (two sheets with spine shadow from `lg`, stacked below; headline lines `Ink` in sequence, ledger rows `Ink` in Ruqaa, `Pen` double underline, `Stamp`, margin note + `Pen` arrow; whole hero visible within ~1s of load); `ProblemWords` (`useScroll` progress → `litCount`; unlit colour = pencil token ≥3:1; key words get a `Pen` underline); `HowReceipt` (index cards + torn receipt loop; runs only while `useInView`, stops when hidden; reduced motion shows the saved receipt); `FeatureSheets` (sticky sheets, CSS `animation-timeline: view()` settle, `CountUp` on the first); `TrustFootnotes`; `LastPage` (`Pen` signature, Ruqaa watermark with scroll-driven slide). Scroll reveals use CSS `@supports (animation-timeline: view())` so content is visible without support. `Header` becomes the ledger nav (brand + "دخول" underlined link + language toggle); `Footer` a ruled sign-off. Keep `generateMetadata`.
- [ ] **Step 5: Run** tests, typecheck, lint, build — Expected: PASS; confirm with the build output that no `components/marketing/*` module appears in `(app)` route chunks.
- [ ] **Step 6: Commit** `feat(marketing): ledger spread landing with ink and stamp motion`.

### Task 9: Ask as receipts

**Files:**
- Modify: `frontend/src/components/ask/AskView.tsx`, `Composer.tsx`, `SaveCard.tsx`, `ExamplePrompts.tsx`, `ManualEntrySheet.tsx`
- Modify: `frontend/src/components/EvidenceChips.tsx`, `frontend/src/components/ConfirmCard.tsx`

**Interfaces:**
- Consumes: Task 2 `Stamp`, `Settle`, `Ink`; Task 3 `NotebookLoader size="sm"` replaces the typing indicator; existing `nextSaveState` unchanged.
- Produces: i18n key `savedStamp` "اتسجّل"/"Logged".

- [ ] **Step 1: Restyle** per spec §10: thread on ruled paper; user messages in blue Ruqaa (short) falling back to Plex for messages over 80 characters; replies in Plex inside paper slips; `SaveCard` as a torn receipt, `Stamp savedStamp` when state becomes `"saved"`, Undo unchanged; mic button pulse while recording; loader while awaiting `/api/agent`.
- [ ] **Step 2: Run** existing tests (`ask.test.ts`, `drafts.test.ts`) and typecheck/lint — Expected: PASS (behaviour unchanged).
- [ ] **Step 3: Manual**: log "دفعت ٢٥٠ بنزين", tap Save twice quickly (one entry), Undo, voice path, "Add manually" sheet.
- [ ] **Step 4: Commit** `feat(ask): receipt confirm card with saved stamp`.

### Task 10: Insights, goals, ledger, setup

**Files:**
- Modify: `frontend/src/components/FindingCard.tsx`, `GoalCard.tsx`, `GoalForm.tsx`, `ProgressRing.tsx`, `Ledger.tsx`, `LedgerView.tsx`, `SetupForm.tsx`, `frontend/src/app/(app)/{insights,goals,ledger,setup}/page.tsx`, `frontend/src/app/offline/page.tsx`

**Interfaces:**
- Consumes: Task 1 utilities, Task 2 `Pen`/`Settle`, Task 6 ledger table styles (extract them into a shared `components/LedgerTable.tsx` used by both `RecentLedger` and `Ledger`).

- [ ] **Step 1: Restyle**: finding cards as notes (amber pencil for warnings), `ProgressRing` drawn with `Pen` (keep its RTL fix and `pct`/`label` API), ledger page using `LedgerTable` with filters as underlined fields, setup on a ruled sheet, offline page with the static notebook.
- [ ] **Step 2: Run** all tests, typecheck, lint — Expected: PASS.
- [ ] **Step 3: Commit** `feat(ui): ledger styling for insights, goals, ledger and setup`.

### Task 11: Verification pass

**Files:**
- Modify: `docs/superpowers/specs/2026-12-02-daftar-redesign-design.md` (only if token values changed in Task 1: record the final values)

- [ ] **Step 1: Run** `pnpm typecheck && pnpm lint && pnpm test && pnpm build` at the repo root — Expected: all pass.
- [ ] **Step 2: Bundle check**: compare `(app)` route First Load JS in `next build` output against `main` (`git stash`-free: build `main` in a worktree). Expected: growth ≤ ~35KB gzip.
- [ ] **Step 3: Lighthouse mobile** on `/` (prod build, `pnpm start`): performance not below `main`'s score, CLS < 0.1.
- [ ] **Step 4: Manual matrix**: 375px and 1280px × ar/en × light/dark × reduced motion on/off; keyboard-only through landing, login, dashboard, Ask; iPhone Safari and Android Chrome (device or emulation): page turn, theme circle, loader, OTP autofill.
- [ ] **Step 5: Record** contrast output (Task 1 test), bundle delta and Lighthouse numbers for the PR description.
- [ ] **Step 6: Commit** any fixes as `fix(ui): …`.
