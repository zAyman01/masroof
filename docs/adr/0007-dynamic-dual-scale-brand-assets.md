# 0007. Dynamic Dual-Scale Brand Assets

Status: accepted

## Context

Masroof's **Daftar Qadim** redesign defines distinct Day (aged ruled paper `#f4e9c8`, Nile-green ink `#0f5f51`, red double margin `#a83a2a`, bookcloth `#0f4f44`, gold foil `#c8b77e`) and Night (charcoal black-page `#151a18` with sage/brick/old-gold gel pens `#86c6a4` / `#d98b7e` / `#e0b872`) visual tokens. Existing vector and raster brand assets (`frontend/public/brand/mark.svg`, `frontend/src/app/icon.svg`, and `frontend/scripts/build-icons.mjs`) still emitted a static pre-redesign `#0f6b5c` palette and single-scale geometry, and `2026-12-02-daftar-redesign-design.md` initially assumed keeping the older `م` coin-ring shape. Additionally, `GLOSSARY.md` reserves **Ledger** (presented as **Daftar**) and explicitly avoids the term `wallet` so the product is never confused with a money wallet or bank account.

## Decision

- **Daftar Folio & Note emblem**: Adopt the **Daftar Folio & Note** (`غلاف الدفتر والورقة النقدية`) emblem — a tailored folio cover with crimson stitch seam and gold clasp revealing a crisp Nile-green currency slip — avoiding the term `wallet` in product docs and code identifiers per `GLOSSARY.md`, while keeping accessible UI copy as `"Masroof مصروف"`.
- **Two optical tiers per emblem**:
  - **Micro (`32x32` viewBox)** in `frontend/src/app/icon.svg` inside a framed rounded tile (`rx=7`), swapping from Nile bookcloth (`#0f4f44`) + cream/gold foil (Day) to charcoal black-page (`#151a18`) + sage gel-pen/gold foil (Night) via `@media (prefers-color-scheme: dark)`. Also emit a `32x32` `frontend/src/app/favicon.ico` fallback for legacy user agents.
  - **Full Emblem (`64x64` viewBox)** in `frontend/src/components/Logo.tsx` (transparent, bound live to CSS theme variables `--green`, `--margin`, `--ink`, `--paper-2`, `--rule`, `--amber`, `--foil`) and `frontend/public/brand/mark.svg` (standalone Light/Dark SVG via `@media (prefers-color-scheme: dark)`).
- **Responsive bilingual wordmark**: Pair `Playpen Sans Arabic` (`font-display`) for `مصروف` with `Alexandria` (`font-sans`) for `Masroof`, rendering both scripts from `sm:` upward and the active language only on compact mobile screens.
- **Deterministic Light/Dark raster generation & PWA cache bust**: Extend `frontend/scripts/build-icons.mjs` to render PWA/Apple tiles (`apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `maskable-512.png`), `favicon.ico`, Light/Dark `2048x2048` & `2400x1260` HD assets under `public/brand/`, and Daftar-ruled `public/og.png` (`1200x630`) using authentic **Playpen Sans Arabic** and **Alexandria** typography. Update `frontend/src/app/manifest.ts` to Daftar colors (`#f4e9c8` / `#0f4f44`) and bump `frontend/public/sw.js` `CACHE_VERSION` from `"v1"` to `"v2"`.

## Consequences

- Browser tabs, legacy favicon clients, PWA home screens, inline headers/sidebars, and social cards remain cohesive across Day and Night modes without duplicating routes.
- Supersedes the static-mark assumption in `docs/superpowers/specs/2026-12-02-daftar-redesign-design.md` (`#212`).
- Re-running `node scripts/build-icons.mjs` deterministically refreshes all raster brand outputs from a single source definition.
