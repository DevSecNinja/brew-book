# Tasks: Published review link

**Feature**: 002-published-review-link | **Spec**: ./spec.md | **Plan**: ./plan.md

## Phase 1: Foundational

- [x] T001 Record the data source (`github`, `sample`, `sample-fallback`) in
      `scripts/build-data.js` output.
- [x] T002 Add `scripts/lib/review-link.js`: canonical URL via `itemPath()`,
      live-review links, comment body with marker, create/update/none plan.

## Phase 2: User Story 1 — Link the published review (P1)

- [x] T010 Add `scripts/notify-published.js`: wait for the live `BUILD_ID`,
      then upsert one comment per live review issue.
- [x] T011 Expose the build job's `build-id` and add the `review-links` job to
      `.github/workflows/pages.yml`, gated per site on its deploy result.

## Phase 3: User Story 2 — No duplicates (P1)

- [x] T020 Tests: one comment per review, re-run is a no-op, moved page edits
      the comment, foreign marker ignored, no link for stale or sample builds.

## Phase 4: Polish

- [x] T030 Document the link comment in `README.md`.
