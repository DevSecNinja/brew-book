# Tasks: Best brew settings and the brew-guide feed

**Feature**: 003-best-brew-settings | **Spec**: ./spec.md | **Plan**: ./plan.md

## Phase 1: Foundational

- [x] T001 Add `ratioToWater()`, `formatRatio()` and `bestSettingsRows()` to
      `src/text.js`.
- [x] T002 Add `scripts/lib/best-settings.js`: candidate filter, ranking, and
      recipe values with normalized ratio.
- [x] T003 Declare `bestSettings` and `brewGuide` in `products/coffee.js`; guard
      both blocks in `tests/products.test.js` (real fields, form options, https
      origin, safe feed path). Tea declares neither.

## Phase 2: User Story 1 — Best settings on the bean page (P1)

- [x] T010 Attach `item.bestSettings` in `scripts/lib/aggregate.js` when the
      product configures it.
- [x] T011 Render the panel in `src/views/item.js` and `scripts/build-site.js`.

## Phase 3: User Story 2 — Feed for the brew guide (P1)

- [x] T020 Add `buildFeed()` and `headersFile()`; write
      `dist/<product><feedPath>` from `scripts/build-site.js` only when
      `brewGuide.feedPath` is set.
- [x] T021 (review of #136) Write `dist/<product>/_headers` for every product:
      detach the default `Access-Control-Allow-Origin` on `/*`, then grant the
      feed to the guide origin only. Verify both previews.

## Phase 4: Tests and polish

- [x] T030 Tests: ratio parsing, ranking and ties, missing values, Pre-ground,
      feed shape and ratio range, `_headers` rules for both products (no
      wildcard origin values), tea opt-out, panel in the SPA (XSS-safe, a11y).
- [x] T031 Document the panel, the feed and `_headers` in `README.md` and
      `specs/001-bean-book-website/data-model.md`.
