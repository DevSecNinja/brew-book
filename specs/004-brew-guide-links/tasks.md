# Tasks: Brew-guide links

**Feature**: 004-brew-guide-links | **Spec**: ./spec.md | **Plan**: ./plan.md

## Phase 1: Foundational

- [x] T001 Extend `brewGuide` in `products/coffee.js` with `name`, `linkLabel`
      and `params`; guard them in `tests/products.test.js`.
- [x] T002 Add `brewGuideUrl()` and `relatedLinks()` to `src/text.js`.

## Phase 2: User Story 1 — Brew this on V60 (P1)

- [x] T010 Render the button in the facts panel of `src/views/item.js` and
      `scripts/build-site.js`, with `.panel-actions` in `styles.css`.

## Phase 3: User Story 2 — Footer link (P2)

- [x] T020 Render `relatedLinks()` in the footers of `src/app.js` and
      `scripts/build-site.js`.

## Phase 4: Tests and polish

- [x] T030 Tests: URL format and parameter order, ratio range, no pour-over
      review, encoding and length cap, tea opt-out, SPA button and footer.
- [x] T031 Document the button and footer link in `README.md` and
      `specs/001-bean-book-website/data-model.md`.
