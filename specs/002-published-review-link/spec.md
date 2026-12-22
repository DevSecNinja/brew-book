# Feature Specification: Published review link

**Feature Branch**: `002-published-review-link`

**Created**: 2026-12-02

**Status**: Implemented

**Input**: Issue #117: "After a review issue has been successfully published and
its site deployment has completed successfully, add a comment to that original
review issue containing a direct link to the published item page."

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Find my published review (Priority: P1)

A reviewer whose bean or tea review was published gets a comment on their review
issue that links to the item's page on Bean Book
(`https://coffee.ravensberg.org`) or Leaf Book (`https://tea.ravensberg.org`),
so they don't have to search the site for it.

**Independent Test**: Run the notifier against live data that contains the
review and a GitHub API without a link comment; exactly one comment with the
item's canonical URL is created.

**Acceptance Scenarios**:

1. **Given** a published bean review that the deployed Bean Book contains,
   **When** the Pages run finishes, **Then** its issue has one comment naming
   the "published review page" on Bean Book with the item's canonical URL.
2. **Given** the same for a tea review, **Then** the link points to Leaf Book.
3. **Given** a failed build or deploy, an unpublished issue, or a review the
   live site doesn't contain, **Then** no comment is posted.

---

### User Story 2 - No comment noise (Priority: P1)

Re-runs, scheduled rebuilds and edits of a published review never add a second
link comment.

**Acceptance Scenarios**:

1. **Given** an issue that already has the link comment, **When** any later
   Pages run deploys, **Then** nothing changes.
2. **Given** the item's URL changed (for example its name was edited),
   **When** the next deploy goes live, **Then** the existing comment is edited
   to the new URL rather than a new one added.

### Edge Cases

- The validation bot publishes with `GITHUB_TOKEN`, whose events start no
  workflow. It therefore dispatches the Pages workflow right after publishing,
  and that run's deploy posts the link.
- A build that fell back to the sample fixtures reuses real issue numbers and
  must never produce links.
- A comment by someone else that contains the marker must not count.
- Unpublishing a review leaves its comment in place (out of scope).

## Requirements _(mandatory)_

- **FR-001**: The URL MUST come from the product config (`site.url`) and the
  shared `itemPath()` used for the page's canonical URL.
- **FR-002**: Links MUST only be posted after the product's production deploy
  succeeded and the live site serves this run's `BUILD_ID`.
- **FR-003**: Only reviews in that live data, built from live issues
  (`source: "github"`) of this repository, get a link.
- **FR-004**: Each issue MUST carry at most one link comment by the workflow
  bot, identified by a hidden marker; it is created, edited or left alone.
- **FR-005**: The logic MUST be generic over products (Principle VI) and covered
  by automated tests.

## Success Criteria

- **SC-001**: Every live review issue has exactly one link comment after the
  first production deploy that contains it.
- **SC-002**: A re-run of a successful Pages run performs no comment writes.
