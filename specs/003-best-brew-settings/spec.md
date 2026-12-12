# Feature Specification: Best brew settings and the brew-guide feed

**Feature Branch**: `003-best-brew-settings`

**Created**: 2026-12-12

**Status**: Implemented

**Input**: Issue #134: "At build time, derive per-bean 'best settings' (ratio
and grind) from the highest-rated published V60 / pour-over reviews, using a
clear deterministic rule, and show them on the bean page. Publish them as a
small static JSON file (coffee only) with cross-origin read access for exactly
`https://v60.ravensberg.org` on that path." Part of the V60 ↔ Bean Book
connection (#133).

## Clarifications

### Session 2026-12-12

- Q: Which reviews count as "V60 / pour-over"? → A: Reviews whose sanitized
  `How did you brew it?` value is exactly `V60 / Pour-over`. The method list
  lives in the product config, so another product or method can opt in without
  core changes.
- Q: Should the settings combine values from several reviews? → A: No. Take
  one whole recipe from one review, because a ratio from one cup and a grind
  from another were never brewed together.
- Q: How are ties broken? → A: Highest rating first. On equal ratings, prefer
  the review with more recorded settings, then the most recent (`submittedAt`),
  then the highest issue number. The result is deterministic for any input
  order.
- Q: What about reviews with missing values? → A: A pour-over review that
  records no ratio, grind setting, grinder or grind size (`Unknown` counts as
  missing) is not a candidate. A candidate's missing values stay missing; they
  are never filled in from a lower-rated review.
- Q: How is the free-text Brew ratio parsed? → A: The sanitizer already
  normalizes it to `a:b` (it accepts `1:16`, `1/16`, `1-16`, `1x16` or a bare
  `16`). The summary converts that to grams of water per gram of coffee,
  `b / a`, rounded to one decimal, and shows it as `1:N`.
- Q: Which ratios reach the feed? → A: Only 1:14–1:18, the brew guide's range
  (the same range #135 uses for links). The bean page still shows the
  reviewer's own ratio, whatever it is.
- Q: Which "rating" goes in the feed? → A: The bean's average rating, as shown
  on the site. The bean page names the rating of the review the settings came
  from.
- Q: Is the grinder included? → A: Yes. A setting such as "100 clicks" only
  means something with its grinder, and the site already shows it.
- Q: Which beans are in the feed? → A: Only beans that have a summary. Beans
  without pour-over settings are left out.
- Q: How is cross-origin access granted? → A: With a Cloudflare Pages
  `_headers` file in the deployed directory, setting
  `Access-Control-Allow-Origin: https://v60.ravensberg.org` on the feed path
  only.
- Q: What about Cloudflare Pages' default `Access-Control-Allow-Origin: *` on
  every other asset? → A: Removed on both sites (owner decision, 2026-12-12,
  from review of #136). Every product's `_headers` starts with a `/*` rule
  that detaches `Access-Control-Allow-Origin`. The feed rule comes after it,
  because Pages applies rules in file order. The result: the feed allows
  exactly the guide, and no other path sends a CORS header.
- Q: What does Leaf Book get? → A: No summary and no feed, because tea has no
  equivalent guide and its config leaves the feature off. It still gets a
  `_headers` file with only the `/*` detach rule.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - See what worked best (Priority: P1)

A visitor on a bean page sees the ratio and grind from its best-rated V60 /
pour-over review, so they can brew it the way it scored highest.

**Independent Test**: Build a bean with pour-over reviews rated 3.5 and 4.25;
its page shows the 4.25 review's ratio, grinder, setting and grind size, and
names that review's rating.

**Acceptance Scenarios**:

1. **Given** a bean whose best pour-over review records ratio `1:16` and grind
   `Kingrinder K6 @ 100 clicks (Medium)`, **When** its page renders (prerendered
   or SPA), **Then** a "Best V60 settings" panel shows those values.
2. **Given** two pour-over reviews with the same top rating, **Then** the
   panel uses the one with more recorded settings, then the most recent.
3. **Given** a bean with only espresso reviews, or pour-over reviews without
   any settings, **Then** no panel renders.
4. **Given** any Leaf Book tea page, **Then** no panel renders.

---

### User Story 2 - The brew guide can read the settings (Priority: P1)

The V60 Brew Guide (`https://v60.ravensberg.org`) fetches one static JSON file
to offer Bean Book beans with their best settings.

**Independent Test**: Build the coffee site; `dist/coffee/api/v60-beans.json`
lists the summarized beans, and `dist/coffee/_headers` removes the default
wildcard CORS everywhere and grants that file, and only that file, to
`https://v60.ravensberg.org`.

**Acceptance Scenarios**:

1. **Given** a coffee build, **Then** `/api/v60-beans.json` contains
   `{ "version": 1, "generatedAt", "beans": [...] }` with one entry per
   summarized bean: `slug`, `name`, `roaster`, `rating`, `url`, and the optional
   `ratio`, `grinder`, `grindSetting`, `grindSize`.
2. **Given** a best ratio outside 1:14–1:18, **Then** that entry omits `ratio`.
3. **Given** the deployed site, **When** the guide requests the file from its
   origin, **Then** the response allows exactly that origin, and other paths
   (e.g. `/data/items.json`, `/`) send no `Access-Control-Allow-Origin` at all.
4. **Given** a tea build, **Then** `dist/tea` has no feed, and its `_headers`
   only detaches `Access-Control-Allow-Origin` site-wide.

### Edge Cases

- A ratio written with a non-1 coffee side (`15:250`) is converted (`1:16.7`).
- Pre-ground reviews have no grinder or setting (the sanitizer drops them) but
  can still contribute a ratio and grind size.
- `Unknown` grind size counts as missing.
- Hostile text in the grinder or setting is already sanitized. The SPA renders
  it with `textContent`, the prerenderer escapes it, and the feed is
  `JSON.stringify` output.
- Unpublishing the best review changes the summary on the next build.

## Requirements _(mandatory)_

- **FR-001**: The summary MUST be computed at build time from the same
  sanitized, published reviews as the rest of the site (Principles I, III,
  VII).
- **FR-002**: The candidate methods, the settings fields and their labels, the
  feed path, the allowed origin and the ratio range MUST come from the product
  config. The shared core stays generic, and a product without the config gets
  nothing (Principle VI).
- **FR-003**: The selection rule MUST be the one in Clarifications and MUST NOT
  depend on input order.
- **FR-004**: Both renderers MUST show the same panel from the same item data.
- **FR-005**: The feed MUST contain only values already shown on the site, with
  no reviewer identity. Optional keys are omitted rather than null.
- **FR-006**: The feed's `Access-Control-Allow-Origin` MUST be exactly the
  configured origin. No `Access-Control-Allow-Origin` value may ever be a
  wildcard, though path selectors such as `/*` may be. Every product's
  `_headers` MUST remove the platform's default header from all other paths.
- **FR-007**: Tests MUST cover ratio parsing, tie-breaking, missing values, the
  feed output, the `_headers` rules for both products and the tea opt-out.

## Success Criteria

- **SC-001**: Every coffee bean with a recorded pour-over recipe shows exactly
  one best-settings panel, identical in the prerendered and SPA pages.
- **SC-002**: The feed validates against the contract above for every build,
  and the tea build output is unchanged apart from the regenerated build id.
