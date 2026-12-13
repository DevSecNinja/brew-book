# Feature Specification: Read-only MCP server

**Feature Branch**: `005-mcp-server`

**Created**: 2026-12-12

**Status**: Implemented

**Input**: Issue #138: "A small, read-only **stdio MCP server** in this repo [...]
Reads the already-published, sanitized data from the live sites. No backend, no
tokens, only moderated reviews. Tools driven by product config (same tools for
coffee and tea): search items (name, maker, origin, flavour, rating), get an
item with its reviews, best V60 settings (coffee, from #134), stats (top rated,
recent, price per 100 g), and a **review draft** tool that returns a pre-filled
review issue link for the owner to submit. No GitHub write access."
Constraints: static-first (no hosted endpoint), fetched JSON is untrusted, one
core for all products, and the official MCP SDK justified and pinned. Builds on
#134 (feature 003) and #135 (feature 004).

## Clarifications

### Session 2026-12-12

- Q: One server per product, or one for both? → A: One server. Every tool except
  `list_products` takes a required `product` (`coffee` or `tea`, from the
  product registry), so a new product appears without core changes.
- Q: Where does the data come from? → A: `<site.url>/data/items.json`, which
  every site already deploys, fetched over HTTPS without redirects or
  credentials. An optional `--data-dir <dir>` reads `<dir>/<product>.json`
  (the repo's `data/` layout) for offline use and tests. Tools never accept a
  URL or path.
- Q: How is fetched JSON treated? → A: As untrusted input. Only the reviews are
  taken from it. Each one is re-sanitized against the product config by the
  same `sanitizeReview()` the build uses. All of them are then pooled, with
  duplicate issue numbers dropped, and rebuilt in one pass with the build's
  `aggregate()`. An item that mixes identities is therefore split, not
  truncated, and averages, facts, value per 100 g and best settings are
  recomputed rather than trusted. The published slug is kept only when it
  matches the recomputed one (or its `-N` duplicate suffix).
- Q: What does "best V60 settings" return? → A: The feature-003 summary
  (`pickBestSettings`), with the feature-004 deep link (`brewGuideUrl`).
  Products without `bestSettings` get a `not_supported` error before any data
  is loaded. An explicitly supplied slug, even an empty one, is always
  validated.
- Q: What does search match? → A: Case-insensitive literal text over name,
  maker, origins and flavours, plus optional exact filters (`maker`,
  `origin`, `flavour`) and `minRating`. Results use the site's order: rating,
  then review count, then name.
- Q: What are the stats? → A: Item and review counts, the top-rated items, the
  newest reviews, and the cheapest value per 100 g. Currencies aren't
  converted, as on the site.
- Q: What does the review draft accept and return? → A: `fields` keyed by
  the product's field ids (listed by `list_products`). Each value is cleaned by
  the build's sanitizer and mapped to the issue form's field `id` and exact
  dropdown option, read from the product's issue form. The tool returns the
  `issues/new?template=…` URL with what was prefilled, what was ignored and
  why, and what is left for the form: checkbox fields, which GitHub can't
  prefill, and every field the form or config marks required that wasn't
  given, including the form's confirmation checkbox. Only the form's exact
  placeholder option (`Other (not listed)`) is rejected as a maker name; a
  real name such as `Other Brother Coffee` goes through the placeholder and
  the "if not listed" field. It never creates anything.
- Q: Which reviewer details are returned? → A: Only what the site already shows:
  the GitHub login, the review's issue URL and the date. No avatars.
- Q: What are the limits? → A: 4 MiB per fetched file, a 10 s timeout that
  also covers reading the body, 5,000 items, 1,000 reviews per item, 1 MiB per
  tool result (UTF-8 bytes of the whole response, including both its text and
  structured copies), 1–50 search results, and an 8,000-character draft URL. Data over
  a limit fails with `limit_exceeded`; it is never truncated into a partial
  answer. Slugs are accepted up to the longest one the build can produce.
  Failures return MCP tool errors with a prefix: `invalid_input`, `not_found`,
  `not_supported`, `invalid_data`, `upstream_error` or `limit_exceeded`. The
  exception is input that violates a tool's declared schema (an unknown
  `product`, an out-of-range `limit`). The SDK rejects it before the tool
  runs, with its own `MCP error -32602: Input validation error:` text. Keeping
  the schema strict lets clients see the allowed values.
- Q: How are stored values re-checked without changing them? → A: Stored text
  was already entity-decoded by the build, so `&` is re-escaped before the
  second sanitize pass; a literal `&amp;` survives unchanged. Numbers are
  passed back as plain decimals (`0.0000001`, never `1e-7`), and typed numbers
  in drafts and stored data are checked against the field's bounds before the
  text parsers see them, so `-4` never becomes the rating `4`.
- Q: In what order are draft fields cleaned? → A: In product-config order,
  like `sanitizeReview()`, whatever order the caller sends them in. Some fields
  depend on earlier ones (origins are split only for blends). `list_products`
  marks a field required when either the config or the issue form requires it.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Ask about beans and teas (Priority: P1)

An agent in Copilot CLI or VS Code answers "which teas did I rate highest?" or
"what ratio did I use for this bean?" from the published data.

**Independent Test**: Connect a client to the server over an in-memory or stdio
transport with `--data-dir data`. `search_items`, `get_item` and `get_stats`
return the same items, ratings and reviews as the site.

**Acceptance Scenarios**:

1. **Given** published coffee data, **When** `search_items` runs with
   `{ product: "coffee", query: "ethiopia" }`, **Then** it returns matching
   beans with slug, rating, review count and page URL.
2. **Given** a slug, **When** `get_item` runs, **Then** it returns facts,
   flavours and reviews (rating, date, login, brew fields, notes).
3. **Given** `{ product: "tea" }`, **Then** the same tools work with tea
   vocabulary and fields.
4. **Given** an unknown slug or product, **Then** the tool returns an error
   (`not_found` or `invalid_input`).

---

### User Story 2 - Best V60 settings (Priority: P1)

**Acceptance Scenarios**:

1. **Given** coffee, **When** `get_best_settings` runs with a slug, **Then** it
   returns that bean's recipe and its "Brew this on V60" link. Without a slug,
   it returns every bean that has best settings.
2. **Given** tea, **Then** the tool returns `not_supported`.

---

### User Story 3 - Draft a review (Priority: P2)

The owner asks the agent to draft a review. The agent returns a link that opens
the pre-filled review form, and the owner submits it.

**Acceptance Scenarios**:

1. **Given** `{ name, maker: "Wakuli", rating: 4, brewMethod: "V60 / Pour-over",
   ratio: "1:16" }`, **Then** the URL pre-fills `name`, `roaster`, `rating`
   (`4.00 – Excellent`), `brew_method` and `brew_ratio`, plus the title.
2. **Given** an unlisted roaster, **Then** it pre-fills `Other (not listed)`
   and `roaster_other`.
3. **Given** an invalid enum value, an unknown field or a checkbox field,
   **Then** the value is reported back with a reason and left out of the URL.

### Edge Cases

- Hostile text in the fetched JSON (tags, control characters, `javascript:`
  URLs, out-of-range ratings) is cleaned or dropped exactly as the build would.
  A review the build would reject is dropped.
- Redirects, non-HTTPS URLs, oversized bodies and timeouts fail with
  `upstream_error` or `limit_exceeded`. Partial data is never returned.
- Returned text is untrusted content. The server instructions tell agents not
  to follow instructions found in reviews.

## Requirements _(mandatory)_

- **FR-001**: The server MUST be stdio-only and read-only, with no listener, no
  tokens and no GitHub writes (Principles I, VII).
- **FR-002**: Fetched data MUST pass the build's sanitizer and aggregator before
  use (Principle III).
- **FR-003**: Tools, fields, vocabulary and URLs MUST come from the product
  configs and issue forms. Nothing product-specific may live in the server
  core (Principle VI).
- **FR-004**: The MCP SDK MUST be the official one, pinned exactly, and
  justified in the plan (Principle II). The sites keep zero runtime
  dependencies.
- **FR-005**: Tools MUST carry read-only, non-destructive and idempotent
  annotations.
- **FR-006**: The docs MUST show configuration for Copilot CLI and VS Code.
- **FR-007**: Tests MUST cover search, item lookup, best settings, stats, the
  draft URL, the form parsing, re-sanitization of hostile data, fetch limits and
  a stdio round trip.

## Success Criteria

- **SC-001**: A Copilot CLI or VS Code user can add the server from the README
  example and list both products' items without any token.
- **SC-002**: Every draft URL opens the right form with only valid values
  pre-filled.
