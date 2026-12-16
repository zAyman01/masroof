# 0008. Simplified Brand Mark

Status: accepted

## Context

The Daftar Folio & Note emblem from ADR 0007 packed seven shapes, an inner stitch frame, dashed stitching, a clasp and three rule lines into a `32x32` header/favicon footprint. At navigation bar and tab sizes the fine strokes cluttered the silhouette. A first simplification replaced the concept with an unrelated folded-page-and-coin tile; the concept itself (a folio with a clasp, a stitch seam and a currency slip) should have stayed.

## Decision

- Keep the **Folio & Note** concept from ADR 0007 and reduce it to six flat shapes on a `64x64` viewBox: a ruled paper body, a crimson stitch seam, one rule line, a gold currency slip, a green folio cover and a gold clasp.
- Dropped from ADR 0007: the inner stitch frame on the cover, the stroke on the clasp, the second rule line, the ink dot on the slip.
- `LogoMark` in `frontend/src/components/Logo.tsx` stays bound to live CSS variables (`--paper-2`, `--ink`, `--margin`, `--rule`, `--foil`, `--green`) so Day and Night themes update seamlessly.
- `frontend/scripts/build-icons.mjs` is the single source for static exports: transparent `public/brand/mark.svg` (Day, Night via `prefers-color-scheme`), the Day-paper tile used by `src/app/icon.svg`, `src/app/favicon.ico`, `src/app/apple-icon.png` and the PWA icons, the Day/Night `2048` marks and the OG cards. At micro size (`icon.svg`, favicon) the rule line is dropped and the seam is solid; `maskable-512.png` scales the folio to `0.8` on a full-bleed tile.
- Bump `CACHE_VERSION` in `frontend/public/sw.js` to `"v4"` so installed service workers refresh cached icon assets.

## Consequences

- The mark reads from `16px` favicons up to social cards and keeps the notebook identity of ADR 0007.
- Supersedes the ADR 0007 geometry only; its palette, wordmark and Day/Night rules still apply.
