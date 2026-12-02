# Frontend redesign: identity, marketing site, app shell, dashboard, Ask

Status: draft for approval, 2026-12-01. Builds on `ROADMAP-platform.md` (Phase 5 PWA shell) and the Phase 1 auth work.

## Intent

Masroof has working features but no face: no logo, a single narrow column, no charts, no install story. The user wants it to look and feel like a product, in three forms from one codebase:

1. a clean public website that explains and sells it;
2. a mobile-app-feel PWA (installable, bottom tabs) for daily use;
3. a real dashboard with charts, as the main signed-in screen.

And one behavioural change: Add and Chat become one **Ask** page. The user types or speaks "I paid 250 for fuel" and gets it logged.

## Goals

- One visual identity: name, logo (mark and wordmark, Arabic and Latin), tokens, light and dark.
- Public site at `/` for signed-out visitors, with a clear path to sign-in.
- Signed-in app shell: bottom tabs below 768px, sidebar from 1024px, installable as a PWA.
- Dashboard with five chart types, all fed by numbers computed in `@masroof/domain`.
- Ask page: composer with mic, one-tap confirm card inline in the thread.
- Arabic-first, full RTL, English supported. Both themes.

## Non-goals

- No change to the trust model. The agent stays read-only and every number still comes from tools. No `{{placeholder}}` or grounding changes.
- No push notifications, service-worker push handler or Telegram (Phase 3 to 5 of the roadmap). The PWA ships manifest, icons, install prompt and an offline shell only.
- No server-side conversation storage (roadmap Phase 2). Ask keeps client-held history as Chat does today.
- No native app. No new pages beyond the list below. No pricing page until pricing exists.

## Anti-goals (failure even if it works)

- Auto-saving without Confirm. Decided: **one-tap confirm** (Option 1). A tap on Save is the only write path.
- Charts that rely on colour alone, or show a number the domain did not compute.
- A marketing site that slows the app (marketing JS must not ship in the app bundle).
- Generic fintech look (blue gradients, glass cards). Identity stays Nile green, paper ground, Arabic type.

## Constraints

- Next.js 16.4.6, React 19.3, Tailwind 4, shadcn/base-ui already in `frontend/`. `AGENTS.md` says Next APIs differ from training data: read `node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md` and `.../metadata/manifest.md` before writing manifest or metadata code.
- Money is integer piasters; formatting goes through `@masroof/domain/money` `formatMoney`.
- Existing auth: `proxy.ts` and `backendFetch` attach the Supabase token. Do not bypass.
- `ui-ux-pro-max` checklist applies: 4.5:1 contrast, 44px touch targets, visible focus, `prefers-reduced-motion`, bottom nav at most 5 items, tabular numerals for money.

## Approaches considered

| | What | Trade-off |
|---|---|---|
| **A. One Next app, route groups (chosen)** | `(marketing)` and `(app)` groups, shared tokens and components, one Vercel deploy | Shared build, but route groups split the bundles |
| B. Two apps in the monorepo | `apps/site` and `apps/web` | Cleaner split, but needs a shared UI package, a second deploy and a cross-domain sign-in. Overhead not earned yet |
| C. Reskin in place | Keep the single column, add charts | Cheapest, but no real app shell or dashboard. Misses the request |

Chosen by the user: A.

## Design

### 1. Identity

- **Name:** Masroof / مصروف. The old "Dafter" name in `masroof-final-plan.md` is retired; the code already says Masroof.
- **Logo:** a mark plus a wordmark. Concept: the Arabic letter م drawn as one geometric stroke whose closed loop is a coin, with a small upward tick (safe to spend). The mark must work at 16px (favicon), on the green PWA icon, and in one colour. The build produces three candidate marks as SVG for the user to pick one; the doc does not fix the drawing.
- **Wordmark:** مصروف in IBM Plex Sans Arabic 700, with "Masroof" in the same family's Latin glyphs.
- **Colour (light):** keep the existing `globals.css` ground and ink: paper `#f5f8f7`, ink `#14302b`, primary `#0f6b5c`. Dark mode is designed together with light, desaturated tonal steps, validated separately.
- **Chart palette (categorical, validated with `validate_palette.js`, light mode):**

  | Slot | Hex | Used for |
  |---|---|---|
  | 1 | `#17917b` | variable spending |
  | 2 | `#5a6fd0` | fixed costs |
  | 3 | `#d0821a` | warnings, projection |
  | 4 | `#c2457f` | overspend, second series |

  Validator result: lightness band, chroma floor, CVD separation (worst adjacent ΔE 16.0) and normal-vision floor pass. Contrast WARN on slot 3 (2.97:1), so amber marks always carry a visible label or table view. The dark-mode set is validated during build against the dark surface; the existing `--fixed`/`--variable` tokens (`#3f4c78`, `#1f9481`) fail the lightness and normal-vision checks and are replaced.
- **Type:** IBM Plex Sans Arabic stays (already loaded, covers Arabic and Latin). Tabular figures (`.num`) for every money value. Scale 12/14/16/18/24/32/48.
- **Icons:** lucide-react (already installed), one stroke width. No emoji.
- **Motion:** 150 to 250ms ease-out for state changes, spring on the confirm card, stagger 40ms on dashboard tiles. All of it off under `prefers-reduced-motion`.

### 2. Route map

| Group | Route | Notes |
|---|---|---|
| `(marketing)` | `/` | Landing. Signed-in visitors are redirected to `/dashboard` by `proxy.ts` |
| `(marketing)` | `/login` | Existing login, restyled |
| `(app)` | `/dashboard` | Home: dashboard with charts |
| `(app)` | `/ask` | New: replaces `/add` and `/chat` (both redirect here) |
| `(app)` | `/insights` | Existing, restyled, charts added to finding cards |
| `(app)` | `/goals` | Existing, progress ring added |
| `(app)` | `/ledger` | Existing, filters and search added |
| `(app)` | `/setup` | Existing; also holds language and install |

### 3. Marketing site (`/`)

One page, Arabic-first with an EN toggle. Sections: hero (headline "say what you spent, know what is safe today", primary CTA to `/login`, phone mockup of the Ask page), how it works in three steps (say it, tap Save, see today's number), the dashboard shown as a real screenshot, Pattern Coach in one block with an example finding, trust block (numbers calculated by code, nothing saved without a tap, nothing sent anywhere), footer. No pricing, no fake testimonials, no invented metrics. Static where possible. Metadata and Open Graph image included.

### 4. App shell

- Below 768px: top bar with logo and cycle chip, bottom tab bar with four tabs: **Home, Ask (centre, raised), Insights, Goals**. Ledger is reached from Home and from a "See all" link; Settings from the top bar avatar.
- 768 to 1023px: same, content max-width 720px, centred.
- 1024px and up: left sidebar with the same four items plus Ledger and Settings, content grid up to 1200px.
- Safe-area insets respected (`env(safe-area-inset-bottom)`), content padded so the bar never covers it, focus moves to `#main` on route change.
- PWA: `app/manifest.ts` (`display: standalone`, `lang`/`dir` from default `ar`/`rtl`, theme colour from tokens), icons 192/512 plus maskable plus Apple touch icon, an install prompt card in Settings and a dismissible one on Home, and a minimal service worker that caches the app shell and shows an offline page. Installability is verified in Chrome devtools. No push code.

### 5. Dashboard (`/dashboard`)

Top to bottom on mobile, a grid on desktop:

1. **Safe to spend** hero tile: the day figure large, a one-line explanation, and the burn-line sparkline. This replaces the current card; formulas are unchanged.
2. **KPI row** (4 tiles with sparklines over the last 6 cycles): income, fixed costs, variable spent, available.
3. **Spend vs income, this cycle** (area chart): cumulative spending by day against the income line, today marked, projected run-out day drawn as a dashed amber segment when `BurnRate` fires.
4. **Fixed vs variable** (single stacked bar per cycle over the last 6 cycles, not a donut): shows the fixed share trend.
5. **Where it goes** (horizontal bars, sorted, top 6 categories plus "Other"): category totals for the cycle.
6. **Recent ledger** (last 8 rows) and the top finding card, with links to `/ledger` and `/insights`.

Chart rules from `dataviz`: one y-axis, never dual-axis; thin marks, 2px surface gaps; recessive grid; tooltips on hover and tap, keyboard reachable; every chart has a "view as table" toggle and a one-sentence text summary for screen readers; legend only when two or more series; no more than six categories before folding into Other; empty and loading states per chart; locale-aware numbers and dates.

Library: Recharts via shadcn's `chart` component. Reason: it is already the shadcn convention in this stack, supports SVG with accessibility layer, and avoids hand-rolling axes and tooltips.

### 6. Ask page (`/ask`)

- Thread of messages, newest at the bottom, with the composer pinned above the tab bar. Composer: multiline text field, mic button (hold or tap to record, reuses `Recorder` logic and the `/api/parse` path), send button. Typing or speaking an expense goes through the existing `/api/agent` and `/api/parse` flow unchanged.
- A reply that carries `drafts` renders a compact **confirm card** inside the thread: one row per entry (amount, category, date), flagged fields outlined in amber with the reason, an inline edit sheet for a row, and one primary **Save** button. Save posts to `/api/entries` with a fresh `crypto.randomUUID()` batch id and disables after the first tap. After saving, the card collapses to "Saved 2 entries" with an Undo that calls the existing soft-delete. Nothing is saved until that tap.
- Answers to questions ("can I afford a 3,000 phone?", "why am I short?") render as before with evidence chips, now styled as cards, with the key figure shown as a large number.
- Empty state shows three tappable example prompts in Arabic and English.
- The form path stays available: an "Add manually" link opens the existing form in a sheet, because typed forms are the fallback when voice or the agent fails.
- Streaming is not added. A typing indicator covers the wait.

### 7. Backend and domain changes (small, additive)

The current `/api/dashboard` returns only the current cycle's totals and rows. Charts need series. Add to `packages/domain/src/series.ts` (pure, tested with the Karim seed):

- `dailySeries(snapshot)`: per day of the current cycle, cumulative variable and total spend, income, and the projected run-out day.
- `cycleHistory(snapshot)`: for up to 6 past cycles plus current, income, fixed, variable and available.

`GET /api/dashboard` includes `daily` and `history` in its response. No schema or migration change. Existing response fields are untouched, so nothing else breaks.

### 8. Testing and verification

- Unit tests for `series.ts` (Karim: 6 cycles; control; a user with no history returns empty arrays, no divide by zero).
- A component test that the confirm card posts once on a double tap and that Undo calls soft-delete.
- Contrast and CVD validation of both chart palettes in CI-free script form, results recorded in the PR.
- Manual: 375px and 1280px, Arabic RTL and English, light and dark, reduced motion, keyboard-only pass, Lighthouse PWA installable check, `pnpm typecheck && pnpm lint && pnpm test && pnpm build`.

## Decided by the user

- Approach A, route groups in one Next app.
- Confirm behaviour: one-tap Save, no auto-save.
- Tab set, chart set and library, as listed in the approaches message.

## My calls (marked so you can reverse them)

- Mobile tabs are Home, Ask, Insights, Goals. Ledger and Settings sit outside the bar to stay at four items.
- Fixed vs variable uses a per-cycle stacked bar instead of a donut, because the trend over cycles is more useful than one cycle's split.
- URLs are kept (`/dashboard`, `/insights`, `/goals`, `/ledger`); only `/add` and `/chat` merge into `/ask` with redirects.
- The logo concept and final drawing are chosen by you from three candidates during build.
- Offline shell only; the app never queues writes offline.

## Left to the builder

File layout inside the route groups, component names, exact spacing, copy for the landing page in both languages, the three logo candidates, dark-mode palette values (must pass the validator), service-worker caching strategy for the shell.
