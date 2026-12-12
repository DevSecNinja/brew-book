# Implementation Plan: Read-only MCP server

**Feature**: 005-mcp-server | **Spec**: ./spec.md | **Issue**: #138

## Summary

`scripts/mcp-server.js` is a stdio MCP server built on the official SDK. The
logic is pure modules under `scripts/lib/`:

- `mcp-data.js` loads one product's published `items.json` (HTTPS or
  `--data-dir`) within strict limits, and rebuilds trusted items with
  `sanitizeReview()` and `aggregate()`.
- `mcp-tools.js` implements search, item, best settings, stats and the product
  list.
- `issue-form.js` reads field ids, labels and dropdown options from an issue form.
- `review-draft.js` turns sanitized field values into a pre-filled
  `issues/new?template=…` URL.

The sites themselves don't change.

## Dependencies (Principle II)

- `@modelcontextprotocol/sdk` **1.32.2** (latest stable, exact pin). It is the
  official MCP TypeScript SDK. Implementing JSON-RPC framing, capability
  negotiation and tool schemas by hand would be more code to secure and keep
  current. Only the server, stdio transport and (in tests) the in-memory
  client are used. The SDK also ships HTTP transports with their own
  dependencies, which this server never imports.
- `zod` **4.6.7** (latest stable, exact pin). It is the SDK's schema peer
  dependency and declares the tool inputs and outputs.

Both are `dependencies` because the server needs them at run time. Nothing in
`src/`, `dist/` or the service worker imports them, so the deployed sites still
ship zero third-party JS. Renovate manages both, like the dev dependencies.

## Design decisions

- **One server, `product` argument.** One client entry serves both sites. The
  `product` enum comes from `PRODUCT_IDS`, and `list_products` describes each
  product: vocabulary, site URL, whether best settings are available, and the
  draft-able fields with their types and options.
- **Trust only re-sanitized reviews.** For each published item, `toRaw()` maps
  its stored reviews back to raw form: ratings and numbers become strings,
  currency becomes its code, and lists are cleaned element by element.
  `sanitizeReview()` rejects or cleans each review, and `aggregate()` rebuilds
  the item. The published slug is kept only when it equals the recomputed slug
  or that slug plus a `-N` suffix. Duplicate slugs are dropped, and malformed
  items are skipped. A file that isn't an object with an `items` array is
  `invalid_data`.
- **Fetch limits.** Only `https:` URLs, `redirect: 'error'`, no credentials,
  a 10 s `AbortSignal.timeout`, and the body is streamed with a 4 MiB cap.
  `--data-dir` reads `<dir>/<id>.json`; it can't name another file, because
  `id` comes from the registry. Each call reads fresh data with no cache, so
  results always reflect the current publication. The result reports
  `generatedAt`, `buildId` and where the data came from.
- **Reuse, not re-implement.** Best settings and the guide link reuse
  `pickBestSettings` (via `aggregate`), `brewGuideUrl` and `itemPath`. Search
  normalization reuses `normalize()`. The draft reuses the exported
  `sanitizeField()` and the product's `extraWarnings()`.
- **Draft from the form, not hard-coded ids.** `parseIssueForm()` reads the
  product's committed issue form (`.github/ISSUE_TEMPLATE/<template>`) for
  each field's `id`, type, label and options, and the title template.
  `tests/products.test.js` already enforces label parity, and a new test
  checks that every product field resolves to a form id. Dropdowns map to the
  exact option text: enums by name, ratings by value, currency by code. A
  `choiceOther` value maps to its option or to `Other (not listed)` plus the
  other field. The title's `<Label>` placeholders are filled only when all of
  them are known.
- **Errors.** Tool failures return `isError` with a prefixed message, never
  success-shaped fallback data. An empty search is a success.

## Constitution check

- I (static): stdio only. There's no listener and no hosted endpoint; the
  server reads the static sites.
- II (dependencies): the two pins above, justified, and not in the site runtime.
- III (untrusted input): fetched JSON passes the build's sanitizer. Tools take
  no URLs or paths, and draft inputs are sanitized too. The instructions mark
  returned text as untrusted.
- VI (one core): no product names in the server; everything comes from
  `products/` and the issue forms.
- VII (owner moderation): only published data is read, and the draft tool only
  returns a link for the owner to submit.

## Files

- `scripts/mcp-server.js`; `scripts/lib/mcp-data.js`, `mcp-tools.js`,
  `issue-form.js`, `review-draft.js`.
- `scripts/lib/sanitize.js`: export `sanitizeField`.
- `package.json`: pinned dependencies, `npm run mcp`.
- `tests/mcp-data.test.js`, `tests/mcp-tools.test.js`,
  `tests/review-draft.test.js`, `tests/mcp-server.test.js`.
- `README.md` (with Copilot CLI and VS Code examples) and
  `.github/copilot-instructions.md`.
