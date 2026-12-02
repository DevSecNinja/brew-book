# Implementation Plan: Published review link

**Feature**: 002-published-review-link | **Spec**: ./spec.md

## Summary

A new `review-links` job in `.github/workflows/pages.yml` runs after both deploy
jobs on production runs. For each site whose deploy succeeded it runs
`scripts/notify-published.js <product>`, which waits until the live
`data/items.json` carries this run's `BUILD_ID`, maps every review in it to its
item's canonical URL, and creates or edits one marker comment per issue.

## Design decisions

- **Reconcile every deploy, not only the triggering issue.** Auto-published
  reviews raise no workflow event, and scheduled runs have no issue at all.
  Reconciling all live reviews covers both, and the marker keeps it idempotent.
  On the first deploy this also links the reviews published before the feature.
- **Live build id as the deploy proof.** The shared `DevSecNinja/.github`
  `pages.yml` exposes no production deployment output, and a successful caller
  job doesn't prove a production target ran. The `BUILD_ID` stamped into the
  live data does, and it also proves the review is in the published build.
- **`source` in the data file.** `build-data.js` records whether the data came
  from live issues; sample fixtures reuse real issue numbers.
- **Update in place.** When the URL changes the bot edits its comment, so the
  issue never shows a stale or second link.
- **No shared script reused.** `DevSecNinja/.github` has no generic issue
  comment upsert (`ci-failure-issue/sync.sh` manages its own issue type), so
  the small upsert lives in this repo's Node core, with no new dependency or
  action. It can move to the shared repo if another site needs it.

## Constitution check

- I (no backend): CI-only; the sites are unchanged.
- II (dependencies): none added; Node `fetch` only.
- III (untrusted input): the comment holds only config values and the URL
  built from the sanitized slug (checked against `[a-z0-9-]+`); issue numbers
  come from the build's own data, checked against this repository's issue URLs.
- VI (one core): `scripts/lib/review-link.js` is product-agnostic.
- VII (owner moderation): only reviews in the published build get a link.

## Files

- `scripts/lib/review-link.js`: pure URL, comment and plan logic.
- `scripts/notify-published.js`: live-build wait and GitHub comment calls.
- `scripts/build-data.js`: adds `source` to the data file.
- `.github/workflows/pages.yml`: `build-id` output and `review-links` job.
- `tests/review-link.test.js`: unit and orchestration tests with a fake API.
