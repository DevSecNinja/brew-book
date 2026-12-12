# Feature Specification: Brew-guide links

**Feature Branch**: `004-brew-guide-links`

**Created**: 2026-12-12

**Status**: Implemented

**Input**: Issue #135: "On beans with V60 / pour-over reviews, add **Brew this
on V60**, linking to https://v60.ravensberg.org with that bean's best ratio
pre-set, using the guide's documented deep-link format. Link to the guide from
the Bean Book site, alongside the existing Leaf Book link." Acceptance: ratios
only within 1:14–1:18; link builder in one place; tea site unaffected. Builds on
specs/003-best-brew-settings (#134).

## Clarifications

### Session 2026-12-12

- Q: What is the deep-link format? → A: The guide's existing Share link:
  `https://v60.ravensberg.org/?ratio=1:16&bean=<name>&roaster=<roaster>`, built
  with `URLSearchParams`. `ratio` is `1:N` with N between 14 and 18 inclusive,
  at most one decimal and a `.` separator. The guide ignores invalid values
  instead of clamping them, so an invalid ratio is never sent. `bean` and
  `roaster` are plain context text, which the guide caps at 80 characters.
  The guide ignores `roaster` without `bean`, so `roaster` is only sent
  together with `bean`. `water` and `coffee` are never sent. The contract is
  final in DevSecNinja/v60-brew-guide#289 (its
  `specs/002-bean-book-deep-links/contracts/recipe-link.md`). #289 MUST be live
  before this feature ships. The current guide ignores `bean` and `roaster`,
  and for a returning visitor with a saved brew it restores that brew's ratio
  over the link's. #289 makes the linked ratio win.
- Q: Which ratio is pre-set? → A: The ratio from the bean's best settings
  (feature 003), if it is within 1:14–1:18. Otherwise the link has no
  `ratio`, and the guide uses its default.
- Q: Which beans get the button? → A: Every bean with at least one published
  review brewed with a `bestSettings.methods` method (`V60 / Pour-over`), even
  when none of them records a ratio. The button still opens the guide with
  the bean named.
- Q: Where does the button go? → A: In the facts panel, next to "Visit bean
  page ↗", opening in a new tab like that link.
- Q: Where is the site-wide link? → A: In the footer, next to the Leaf Book
  link: "Also visit Leaf Book and V60 Brew Guide." The names come from the
  config, joined like a list.
- Q: What does Leaf Book get? → A: Nothing. Tea declares no `brewGuide`, so its
  pages and footer are unchanged.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Brew this bean on the V60 guide (Priority: P1)

From a bean page with pour-over reviews, a visitor opens the V60 Brew Guide
with that bean's best ratio already set.

**Independent Test**: Render a bean whose best pour-over ratio is `1:16.7`; its
"Brew this on V60 ↗" link is
`https://v60.ravensberg.org/?ratio=1%3A16.7&bean=…&roaster=…`.

**Acceptance Scenarios**:

1. **Given** a bean with best ratio `1:16`, **When** its page renders
   (prerendered or SPA), **Then** the link carries `ratio=1:16`, `bean` and
   `roaster`.
2. **Given** a best ratio outside 1:14–1:18, or no recorded ratio, **Then** the
   link has `bean` and `roaster` but no `ratio`.
3. **Given** a bean without any pour-over review, **Then** there is no button.
4. **Given** any Leaf Book page, **Then** there is no button.

---

### User Story 2 - Find the guide from Bean Book (Priority: P2)

Every Bean Book page links to the V60 Brew Guide from the footer, next to Leaf
Book.

**Acceptance Scenarios**:

1. **Given** any Bean Book page (prerendered or SPA), **Then** the footer reads
   "Also visit Leaf Book and V60 Brew Guide." with both names linked.
2. **Given** any Leaf Book page, **Then** the footer still reads "Also visit
   Bean Book."

### Edge Cases

- Names with `&`, `#`, `?`, quotes or non-ASCII text are encoded by
  `URLSearchParams`. In the prerendered HTML the whole URL is also escaped.
- Names longer than 80 characters are cut to 80 before encoding, matching the
  guide's cap.
- A hostile name can't change the host or path. The URL is built from the
  config origin, and the name only appears as a query value.

## Requirements _(mandatory)_

- **FR-001**: One pure link builder, shared by both renderers, MUST build the
  URL from `brewGuide` in the product config (Principle VI).
- **FR-002**: The `ratio` parameter MUST be emitted only as `1:N` with N within
  `brewGuide.ratio`, inclusive, and at most one decimal.
- **FR-003**: The button and the footer link MUST render identically in the SPA
  and the prerendered page. The SPA uses `el()`/`textContent`, and the
  prerenderer uses `esc()` (Principle III).
- **FR-004**: Products without `brewGuide` MUST render exactly as before.
- **FR-005**: Tests MUST cover the URL format, the ratio range, the
  no-pour-over case, encoding and the tea opt-out.

## Success Criteria

- **SC-001**: Every Bean Book bean with a pour-over review has exactly one
  working "Brew this on V60" link, and every Bean Book page links to the guide.
- **SC-002**: Leaf Book output is unchanged.
