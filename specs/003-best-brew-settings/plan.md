# Implementation Plan: Best brew settings and the brew-guide feed

**Feature**: 003-best-brew-settings | **Spec**: ./spec.md | **Issue**: #134

## Summary

`aggregate()` gains an optional, config-driven step that picks each item's best
recipe review and stores the winning settings as `item.bestSettings`. Both
renderers turn that into a "Best V60 settings" panel from the same pure helper.
`build-site.js` writes a Cloudflare Pages `_headers` file for every product
that removes the platform's default wildcard CORS header. When the product
config declares a `brewGuide` with a `feedPath`, it also writes the guide feed
and a rule that allows only the guide's origin to read it. Coffee opts in. Tea
declares neither block, so its data and pages stay as they are; it gets only
the detach rule.

## Config (`products/coffee.js`)

```js
bestSettings: {
  title: 'Best V60 settings',
  methodField: 'brewMethod',          // an enum field on the review
  methods: ['V60 / Pour-over'],       // options of that field that qualify
  fields: [                           // review fields that form the recipe
    { field: 'ratio', label: 'Ratio' },
    { field: 'grinder', label: 'Grinder' },
    { field: 'grindSetting', label: 'Grind setting' },
    { field: 'grindSize', label: 'Grind size' },
  ],
},
brewGuide: {
  url: 'https://v60.ravensberg.org',   // its origin is the only CORS origin
  ratio: { min: 14, max: 18 },         // what the guide accepts
  feedPath: '/api/v60-beans.json',
},
```

## Design decisions

- **One whole recipe from one review.** A rating describes the cup the reviewer
  brewed, so the settings come from one review. Rank by rating desc, then
  number of recorded settings desc, then `submittedAt` desc, then issue number
  desc. Reviews without any recorded setting aren't candidates.
- **Ratio parsing on top of the sanitizer.** `cleanRatio` already normalizes
  the free text to `a:b`. The new pure `ratioToWater("a:b")` in `src/text.js`
  returns `b / a` rounded to one decimal, and `formatRatio(n)` renders `1:N`.
  Both live in `src/text.js` because the SPA link builder in #135 needs them too.
  The summary stores ratios normalized to `1:N`.
- **Summary on the item, not recomputed in the browser.** `item.bestSettings =
  { reviewId, rating, values }` is written into `data/<product>.json`. `values`
  holds only recorded fields, so both renderers just list them. The key is
  absent for products without `bestSettings` (tea data stays byte-identical).
- **Shared rows.** `bestSettingsRows(item, product)` in `src/text.js` returns the
  ordered `{ label, value }` rows. The SPA builds them with `el()` and the
  prerenderer escapes them with `esc()`.
- **Feed keys from config.** An entry is `slug`, `name`, `<terms.maker>`
  (`roaster` for coffee), `rating` (average), the recipe values keyed by field
  id, and `url`. `ratio` becomes a number, and is dropped outside
  `brewGuide.ratio`. Field ids already match the agreed contract (`ratio`,
  `grinder`, `grindSetting`, `grindSize`).
- **`_headers` is generated, not committed.** The repo has no headers file yet;
  CSP is a meta tag. The shared deploy runs `wrangler pages deploy
  dist/<product>`, and Cloudflare Pages reads `_headers` from that directory
  (verified against the current Cloudflare Pages headers docs). The PR preview
  showed that Pages sends `Access-Control-Allow-Origin: *` on every asset by
  default, in production too. At the owner's decision, `headersFile()` emits,
  for every product:
  1. `/*` → `! Access-Control-Allow-Origin`, which detaches the default
     site-wide.
  2. Only when the product publishes a feed, `<feedPath>` →
     `Access-Control-Allow-Origin: <origin of brewGuide.url>`.

  Pages applies rules in file order and `!` only removes what is already set,
  so the feed rule must come second. The policy is product-agnostic and the
  feed rule comes from the config, so nothing product-specific is hard-coded.
  The file itself is never served.
- **No service worker change.** The guide fetches the feed from its own origin,
  outside Bean Book's service worker scope.

## Constitution check

- I (static): the feed is a build artifact; no runtime server.
- II (dependencies): none added.
- III (untrusted input): the summary copies already-sanitized values. The SPA
  uses `textContent`, the prerenderer uses `esc()`, and the feed is
  `JSON.stringify` of strings and numbers. No reviewer identity is included.
- IV (offline PWA): the panel renders from `items.json`, which is already cached.
- V (accessible): the panel is a labelled `<section>` with an `<h2>` and a `<dl>`,
  covered by the axe smoke test.
- VI (one core): the core reads only `product.bestSettings` and
  `product.brewGuide`. Nothing coffee-specific is in `scripts/lib`, `src` or
  `build-site.js`. Tea opts out by omitting the blocks.
- VII (owner moderation): only published, sanitized reviews feed the summary.

## Files

- `products/coffee.js`: `bestSettings` and `brewGuide` blocks.
- `scripts/lib/best-settings.js`: `pickBestSettings()`, `buildFeed()`,
  `headersFile()`.
- `scripts/lib/aggregate.js`: attach `bestSettings` when configured.
- `src/text.js`: `ratioToWater()`, `formatRatio()`, `bestSettingsRows()`.
- `src/views/item.js`, `scripts/build-site.js`: the panel; feed and `_headers`
  output.
- `tests/best-settings.test.js`, `tests/products.test.js`, `tests/a11y.test.js`.
- `README.md`, `specs/001-bean-book-website/data-model.md`.
