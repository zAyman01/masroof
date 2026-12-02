# Daftar redesign: old-ledger editorial look, motion, loader

Status: approved direction, 2026-12-02. Builds on `2026-12-01-frontend-redesign-design.md` (route groups, app shell, dashboard data, Ask). That spec's structure, data and trust rules stay; this one replaces its visual layer and motion rules.

Prototype the user approved: https://claude.ai/artifact/Q8oB2y5ApJ7aspvVxwisyG (version 2). It is the reference for look and motion. Its source is a single HTML file; nothing from it is copied into the app as-is.

## Intent

The first redesign works but reads as a clean, generic shadcn app. The landing is short and small, login is a bare form, and the dashboard is flat. The user wants Masroof to feel like a product with a point of view, with much more motion, on phones and desktops alike.

The chosen identity is **دفتر قديم**: an old household account ledger. Masroof replaces the notebook people's parents kept for monthly spending, so the app looks like that notebook, except it does the sums. Yellowed ruled paper, a red margin, Nile-green ink, handwritten entries, stamps, page turns.

## Decided by the user

- Scope: landing (`/`), login (`/login`) and dashboard (`/dashboard`) get the full redesign. The rest of the app (Ask, insights, goals, ledger, setup, shell) gets the same paper, type and micro-motion.
- Direction A (editorial) from the three shown, pushed toward دفتر قديم. Paper is yellowish (version 2 of the prototype).
- Nile green stays as the brand colour, now as ink. Dark mode is redesigned, and switching theme animates.
- Motion library: Framer Motion.
- Motion is allowed to be rich, but must hold up on phones and desktops and stay fast.
- A loader: a notebook whose pages keep turning.
- Landing gets longer and bigger. Login keeps the email + 6-digit code flow; only visuals change. Dashboard becomes the ledger page; same data, same charts.
- Theme switch spreads as a circle from the toggle (View Transitions), instant where unsupported.

## Goals

- One coherent دفتر look across marketing and app, light and dark.
- Landing that sells: 6 full-height sections (twice the current page), editorial scale, scroll-driven motion.
- Login that feels like opening the notebook.
- Dashboard that reads as this month's ledger page, keeping every number and chart from the current one.
- A notebook loader for app routes and first load.
- 60fps on a mid-range Android; no layout shift from motion.

## Non-goals

- No new data, endpoints, charts or features. `/api/dashboard` and domain code are untouched.
- No auth logic change. `LoginForm`'s server actions stay; only markup and styling change.
- No change to the trust model, one-tap Save, or Ask behaviour.
- No new routes. No illustrations or photos beyond CSS/SVG paper effects.

## Anti-goals

- Skeuomorphism that hurts reading: handwriting font for body text, numbers, form labels or anything the user must read carefully. Ruqaa is for short accents only.
- Text that is invisible until an animation runs. Every animation starts from a readable state or finishes within the first second of load; reduced motion shows final state.
- Motion that blocks input, scroll-jacking, or animating layout properties.
- Marketing-only motion code in the app bundle.
- Losing the Nile-green identity to a generic beige "vintage" look.

## Constraints

- Next.js 16.4.6, React 19.3, Tailwind 4, shadcn/base-ui. Per `AGENTS.md`, read `node_modules/next/dist/docs/01-app/02-guides/view-transitions.md` before route transitions and the `loading.js` docs before the loader.
- RTL first, English supported. Physical directions in motion (ink writing, page turns, slides) mirror in LTR.
- Money stays integer piasters, formatted by `formatMoney`; tabular numerals for every money value.
- Accessibility floor from the first spec stays: 4.5:1 text contrast, 44px targets, visible focus, colour never the only signal, `prefers-reduced-motion` honoured (the OS setting is an accessibility need, kept even though motion is otherwise unrestricted).
- Existing theme mechanism (`THEME_INIT_SCRIPT`, `.dark` class, `ThemeToggle`) stays; only its tokens and the toggle's transition change.

## Approaches considered

| | What | Trade-off |
|---|---|---|
| A. Nile Editorial, pushed to دفتر قديم (**chosen**) | Paper, type, ink and stamp motion | Most distinctive and on-story; needs two extra font families and care to keep reading comfortable |
| B. Deep Nile Glow | Dark-first, glowing greens, depth | Strong dark mode, but closer to the generic fintech look the first spec bans |
| C. Kinetic Bento | Colour blocks, springs | Playful, but says nothing about money or Masroof |

Motion tooling:

| | What | Trade-off |
|---|---|---|
| **Framer Motion + React `<ViewTransition>` + CSS scroll-driven animations (chosen)** | Framer (`motion` package, `LazyMotion` + `domAnimation`, `m.*` components) for in-page motion; React 19.3 `<ViewTransition>` for route page-turns and Suspense loader reveals; CSS `animation-timeline: view()` for simple scroll reveals | Each tool does what it is best at; scroll reveals cost no JS and degrade to visible content |
| Framer only | Use Framer for route transitions too | Fights the App Router's own transition support |
| GSAP | ScrollTrigger timelines | Heavier, a second paradigm, user chose Framer |

## Design

### 1. Tokens (replace values in `frontend/src/app/globals.css`)

Light, "day":

| Token | Hex | Role |
|---|---|---|
| desk | `#d9ceb0` | page background behind sheets |
| paper / paper-2 | `#f4e9c8` / `#ecdfb8` | sheet, raised strip |
| rule | `#c9c3a2` | ruled lines, table rules |
| margin | `#a83a2a` | red margin lines, kickers, table headers, errors (darkened from the prototype's `#b8402f` to pass 4.5:1) |
| pencil | `#8a7f5e` | unlit display words (3:1 minimum) |
| ink / ink-2 | `#2a241a` / `#594f3b` | text, secondary text |
| green | `#0f5f51` | brand ink: primary, money highlights, chart actual spend |
| amber | `#8a4a08` | pencil notes, warnings, projection |
| stamp | `#a3324a` | stamps only |
| note / note-ink | `#f7d96f` / `#3f3108` | sticky note (Pattern Coach) |
| blue | `#34468f` | handwritten user input, fixed-cost hatch |
| cover / foil | `#0f4f44` / `#c8b77e` | notebook cover, loader cover |

Dark, "desk lamp at night": desk `#0d0b07`, paper `#1d1910`, paper-2 `#252015`, rule `#353020`, margin `#d06a58`, pencil `#7a7052`, ink `#efe5c8`, ink-2 `#bdb090`, green `#7fd3b8`, amber `#edb65f`, stamp `#e47a92`, note `#3f3516` / note-ink `#f3e4ad`, blue `#9eacec`, cover `#0b2b25`, plus a faint warm radial glow at the top of the viewport.

Final values as built (machine-checked by `lib/contrast.test.ts`; chart slots by `validate_palette.js` on the paper surface): chart-1..4 light `#00896a` / `#4d62c4` / `#b66a00` / `#b03c86`, dark `#2aa688` / `#7083e0` / `#c98420` / `#d0578f`. The chart steps are separate from the text tokens because the text greens and ambers failed the palette checks as series colours.

Map these onto the existing shadcn names (`--background` = paper, `--primary` = green, `--destructive` = margin, `--muted-foreground` = ink-2, and so on) so components keep working. Chart slots: actual spend = green, fixed = blue hatch, projection = amber dashed, overspend = stamp. Every pair above used for text must pass 4.5:1 on paper in both themes; the builder verifies and adjusts lightness if one fails (the prototype values were not machine-checked). The re-validated chart palette goes through `validate_palette.js` as in the first spec.

Theme colour in `viewport.themeColor` follows the paper (light `#f4e9c8`, dark `#1d1910`).

### 2. Paper and texture

- `.sheet`: paper colour, soft shadow, 3px radius. `.ruled`: repeating line gradient at a 32px baseline plus the red double margin on the inline-start side. Grain: one tiny inline SVG noise tile, static, `mix-blend-mode: multiply` (screen in dark). Foxing: a faint radial darkening at the edges.
- All texture is CSS/inline SVG; no image downloads. Nothing textured animates.

### 3. Type

- **Amiri** 400/700: display headings (landing, page titles, big numbers like safe-to-spend).
- **Aref Ruqaa** 400/700: short handwritten accents only (margin notes, ledger "البيان" column, user's spoken text, greeting). Never body text, never form labels.
- **IBM Plex Sans Arabic** (existing): all UI, body, labels and every money value with tabular numerals.
- Load Amiri and Aref Ruqaa through `next/font/google` with `display: swap` and the `arabic` subset. Aref Ruqaa is loaded only by the layouts that use it, to keep first load small.

### 4. Motion vocabulary

One small set, reused everywhere. Each has a Framer helper in `frontend/src/components/motion/`:

| Name | What | Where |
|---|---|---|
| ink | text revealed by `clip-path` from the inline-start edge (right in RTL), 0.5–0.9s | headlines, ledger entries, handwritten notes |
| pen | SVG stroke drawn via `pathLength` 0→1 | underlines, circles, arrows, step numbers, signature, sparklines |
| stamp | scale 2.2→1 with rotation, then a 2px "thud" on the sheet | Save confirmation, login success, landing trust stamp |
| settle | paper drops in with a slight rotation | cards, sheets, sticky note |
| count | number counts up with ease-out | safe-to-spend and KPI values |
| page turn | route change turns the page around the spine (React `<ViewTransition>` + CSS) | between app routes and landing↔login |

Rules: transform, opacity and clip-path only. Spring overshoot only on stamps and the sticky note. Entrance runs once per mount. Under `prefers-reduced-motion` every helper renders the final state and loops stop. Touch devices (`pointer: coarse`) skip pointer-driven effects and halve parallax.

### 5. Loader

A small notebook with a green cover; three pages keep turning over the spine while short ink lines write and unwrite, with a handwritten caption (`بنفتح الدفتر…`, `بنجيب أرقام الشهر…`). Pure CSS keyframes, no JS.

- `frontend/src/app/(app)/loading.tsx` shows it while a route's server data loads (dashboard, insights, goals, ledger). Its exit and the content's entrance use the Suspense reveal pattern from the Next view-transitions guide.
- The same component is reused inline: Ask while waiting on `/api/agent`, and the login button while sending or verifying the code (small size).
- No artificial delay in the app. The prototype's fixed timing is for demo only.
- Reduced motion: static open notebook plus the caption.

### 6. Theme switch

`ThemeToggle` wraps its class flip in `document.startViewTransition` and animates `::view-transition-new(root)` with a growing `clip-path: circle()` from the button's centre (650–700ms). No View Transitions or reduced motion: instant switch, as today. The page-turn transition and the theme transition must not run at once; route transitions use a named group, the theme uses root.

### 7. Landing (`/`)

Sections, top to bottom (prototype is the reference). The current `DashboardShot` and `PatternCoachBlock` are removed; the hero ledger and the Features sheets replace them.

1. **Spread hero.** On desktop, two pages with a spine shadow; on mobile, one page then the other. Right page: kicker, three-line Amiri headline that inks in line by line (last line in green), lead, CTA "افتح دفترك مجاناً" plus "إزاي بيشتغل". Left page: a ledger (date, item, amount) whose rows write themselves in Ruqaa, a double underline drawn under "آمن تصرفه النهارده 318", a "محسوب بالكود" stamp, and a pencil margin note with an arrow.
2. **Problem.** A large sentence whose words turn from pencil to ink as you scroll, key words underlined in green. Unlit words must still be at least 3:1 (they are display size).
3. **How it works.** Three index cards (slightly rotated, red top edge, pen-circled numbers) next to a torn receipt. When in view, it loops: voice text typed in blue Ruqaa, receipt rows print, Save gets the "اتسجّل" stamp, safe number updates 318→295, and the matching card lifts. The loop pauses off-screen.
4. **Features.** Three sticky sheets that settle on top of each other on scroll: safe per day, run-out projection with Pattern Coach, last 6 cycles.
5. **Trust.** The headline "فلوسك¹، أرقامك²، قرارك³." with three footnotes under a rule.
6. **Last page.** "ابدأ دفترك الشهر ده." CTA, a signature line that draws itself, and a large faint Ruqaa "مصروف" watermark sliding on scroll.

Copy follows the prototype in Egyptian Arabic; English copy is written to match in `marketing-copy`. No invented metrics or testimonials. Scroll reveals use CSS `animation-timeline: view()` with content visible where unsupported; the hero and receipt use Framer.

### 8. Login (`/login`)

- A green cloth cover with foil frame "دفتر مصروف" swings open on the right-hand spine (left in LTR) on first paint, about 1.5s, never blocking input (the form is underneath and focusable once the cover passes 90°).
- Inside: on desktop, a flyleaf (mark drawing itself, "هذا الدفتر ملك:" line filled live from the email's local part in Ruqaa, an example safe-to-spend figure that ticks) next to the form page. On mobile, the flyleaf collapses to a short band above the form.
- Email step: underline-style field on ruled paper (Plex for the typed value inside the real input; Ruqaa only in the decorative owner line), "ابعت الكود".
- Code step slides in (mirrored for LTR). Six ledger cells, auto-advance, backspace goes back, paste fills all, `autocomplete="one-time-code"`. Wrong code: shake plus error text under the field. Success: "أهلاً بيك" stamp, then the existing redirect.
- `LoginForm`'s server actions, validation and redirect behaviour are unchanged.

### 9. Dashboard (`/dashboard`)

A ledger page for the current pay cycle, titled "دفتر <month of the cycle start>" with the cycle range under it, "صفحة <day in cycle> من <cycle length>", and a handwritten greeting, separated from the content by a double rule. Grid: one column on mobile; on desktop 12 columns with hairline column rules instead of cards.

1. Safe to spend: huge Amiri green number that counts up, a red pen circle drawn around it, the one-line explanation, and a pencil note "فاضل 11 يوم" with an arrow.
2. Top finding as a taped sticky note (Pattern Coach), settling in with a slight rotation.
3. KPI row: four columns separated by rules, values count up, ink sparklines draw.
4. Spend vs income on graph paper: actual line in green ink, income line in ink, projection dashed amber, run-out day circled in red with a handwritten label, today marker. Tooltip and "view as table" stay.
5. Fixed vs variable, last 6 cycles: fixed hatched blue, variable solid green, so they differ without colour.
6. Categories: hatched bars, top one solid.
7. Recent entries as a ledger table: red header rule, red column rules, item in Ruqaa, amount in Plex, double-rule page total.

Charts stay on Recharts; they are restyled through tokens and CSS. A hand-drawn wobble (SVG displacement filter) on the actual-spend line is optional: use it only if it costs no visible frame drops on mobile.

### 10. Rest of the app

- **Shell:** sheets on the desk background. Bottom tab bar is a paper strip whose active indicator is a pen underline that slides between tabs (springs). Sidebar on desktop is a notebook edge with index-tab items. Tab names unchanged.
- **Ask:** thread on ruled paper. User messages in blue Ruqaa; replies in Plex. The confirm card becomes a receipt; Save stamps "اتسجّل" and Undo stays. The mic button gets a recording pulse.
- **Insights, goals, ledger, setup:** same paper, type and helpers. Finding cards as notes, goals' progress ring drawn as a pen circle, ledger as the ruled table above.
- **Toasts** (sonner): small paper slips.

### 11. Performance

- `LazyMotion` with `domAnimation` and `m.*` only; Framer is imported only in client components that animate.
- Marketing motion lives under `components/marketing/` and is never imported from `(app)`.
- Loops (hero, receipt, ticking number) stop when off-screen (`useInView`) and on hidden tabs.
- No `will-change` left on idle elements, no animated filters or shadows, no layout properties animated.
- Budget: the `(app)` route group's client JS grows by no more than about 35KB gzip. Lighthouse mobile performance on `/` does not drop below the current score; CLS stays under 0.1.

### 12. Testing and verification

- Unit tests for the motion helpers' reduced-motion branch (renders final state).
- Existing tests keep passing; `LoginForm`'s flow test still passes against the new markup (add one if missing: paste fills six cells and submits once).
- Contrast check of every text pair in both themes, recorded in the PR.
- Manual: 375px and 1280px, RTL Arabic and LTR English, light and dark, reduced motion, keyboard-only, iPhone Safari and Android Chrome (real or emulated), `pnpm typecheck && pnpm lint && pnpm test && pnpm build`.

### 13. Edge states and navigation details

- **Safe to spend at zero or below:** the number turns stamp colour, the red pen circle is replaced by an "تجاوزت" stamp, and the pencil note explains by how much. The explanation line keeps its existing wording from `SafeToSpendCard`.
- **New account, no history:** the dashboard shows an empty ledger page ("الدفتر لسه فاضي") with one CTA to Ask; charts that need history show their existing empty states styled as blank graph paper. No findings: the sticky note is not rendered and the safe tile spans the row.
- **Which navigations turn the page:** changes between top-level app routes (tab bar, sidebar, in-page links to them) and landing to dashboard. Direction comes from tab order via `addTransitionType` (forward turns one way, backward the other); browser back reverses. No page turn on `router.refresh()`, on same-route updates, or landing to login (the cover opening is that transition).
- **English (LTR):** Amiri covers Latin, so load its `latin` subset too and use it for display. Handwritten accents in English use Amiri italic instead of a third font family. Motion directions mirror.

## My calls (marked so you can reverse them)

- The page-turn and Suspense reveals use React's `<ViewTransition>` (what Next 16 recommends) rather than Framer, while Framer handles everything inside a page.
- Ruqaa is decorative only; anything the user must read precisely is in Plex or Amiri.
- The loader appears only while real data loads, never on a timer.
- Charts stay on Recharts instead of hand-drawn SVG, to keep tooltips, keyboard access and table views working.
- Edge states, page-turn scope and English fonts as in section 13.
- The logo mark adopts the **Daftar Folio & Note** dual-scale emblem (`docs/adr/0007-dynamic-dual-scale-brand-assets.md`, superseding the earlier coin-ring `م` shape) with Day/Night dynamic SVG and raster assets.

## Left to the builder

Component and file names inside `components/motion/`, exact durations within the ranges above, English copy, contrast fixes to the token values, the dark glow's exact strength, whether the chart line wobble ships, and how the sidebar's index tabs look.
