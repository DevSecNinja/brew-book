# Data Model: Bean Book & Leaf Book

The pipeline is **generic**. What a field _is_ — its type, whitelist, limits and
whether it describes the item or the individual review — is declared once per
product in `products/<product>.js`, and drives parsing, sanitization,
aggregation, validation and both renderers.

## Field schema (`products/<product>.js` → `fields[]`)

| Key        | Meaning                                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------- |
| `id`       | Key in the raw, sanitized and aggregated objects                                                            |
| `label`    | The `### heading` in the issue form. **Must match the form verbatim**                                       |
| `type`     | See the table below — decides parsing and sanitization                                                      |
| `role`     | Marks the field the core needs: `name`, `maker`, `rating`, `cost`, `weight`, `flavours`, `website`, `notes` |
| `scope`    | `'item'` merges the value into `facts`; omitted keeps it on the Review                                      |
| `required` | A missing/invalid value rejects the whole review                                                            |

### Field types

| Type                | Sanitized to                    | Notes                                                                       |
| ------------------- | ------------------------------- | --------------------------------------------------------------------------- |
| `text` / `longtext` | `string \| null`                | Entity-decoded, tag-stripped, capped (200 / 2000)                           |
| `choiceOther`       | `string \| null`                | Dropdown value, or the freeform `otherLabel` field when "Other …" is picked |
| `enum`              | one of `options`, or `fallback` | Case-insensitive match; unlisted values drop to `fallback` (default `null`) |
| `checklist`         | `string[]`                      | Ticked options only, de-duplicated, capped by `max`                         |
| `rating`            | `number`                        | 1.00–5.00 on the 0.25 grid, else `null`                                     |
| `flag`              | `boolean`                       | Any ticked checkbox                                                         |
| `number`            | `number \| null`                | `integer`, `min`, `max` honoured                                            |
| `date`              | `string \| null`                | `YYYY-MM-DD` only                                                           |
| `url`               | `string \| null`                | `http(s)` only                                                              |
| `currency`          | `{ code, symbol }`              | Defaults to EUR                                                             |
| `ratio`             | `string \| null`                | Normalized to `1:N`                                                         |
| `list`              | `string[]`                      | Split on `", "` only when `splitWhen` matches (blends)                      |

## Review

One published issue → one Review: the metadata below plus one key per field.

| Field         | Type                               | Source / Validation                                             |
| ------------- | ---------------------------------- | --------------------------------------------------------------- |
| `id`          | number                             | Issue number                                                    |
| `url`         | string \| null                     | Issue html_url (`github.com` https only)                        |
| `submittedAt` | ISO date string                    | Issue `created_at`                                              |
| `author`      | `{ login, avatarUrl, profileUrl }` | Issue user; avatar/profile must be GitHub URLs                  |
| `name`        | string                             | `role: 'name'`, required                                        |
| `maker`       | string                             | `role: 'maker'`, required — the roaster (coffee) or brand (tea) |
| `rating`      | number                             | `role: 'rating'`, required                                      |
| …fields       | per schema                         | Everything else declared in `products/<product>.js`             |

### Coffee fields (`products/coffee.js`)

Item scope: `roastType`, `roastLevel`, `blend`, `decaf`, `organic`, `roastDate`,
`origins`, `process`, `species`, `variety`, `website`.

Review scope: `currency`, `cost`, `weightGrams`, `flavours`, `brewMethod`,
`grindSource`, `grinder`, `grindSetting`, `grindSize`, `ratio`, `notes`,
`buyAgain`.

`postProcess()` forces `grinder` and `grindSetting` to `null` when
`grindSource` is `Pre-ground`.

### Tea fields (`products/tea.js`)

Item scope: `teaType`, `form`, `blend`, `caffeineFree`, `organic`, `harvest`,
`harvestYear`, `origins`, `oxidation`, `cultivar`, `ingredients`, `website`.

`ingredients` carries the packet's ingredient list. For a flavoured blend or
tisane it is often the only thing that distinguishes one product from another —
`origins`, `harvest` and `cultivar` describe a single-origin leaf tea and are
usually empty for a blend.

Review scope: `currency`, `cost`, `weightGrams`, `flavours`, `brewMethod`,
`gramsPerCup`, `waterTemp`, `steepTime`, `steeps`, `ratio`, `notes`,
`buyAgain`.

`gramsPerCup` and `ratio` both describe strength. Packets almost always dose as
"X grams per cup" because they don't know the size of your cup, so a reviewer
can record that without inventing a water volume; `ratio` is for when the
leaf-to-water figure is actually known.

## Item (Bean / Tea)

Aggregation of Reviews sharing a normalized identity.

| Field           | Type                          | Notes                                                                                                                               |
| --------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `slug`          | string                        | URL-safe id derived from maker+name; unique within the product                                                                      |
| `key`           | string                        | `normalize(maker)⟟normalize(name)`                                                                                                  |
| `name`          | string                        | Display name (from the most recent review)                                                                                          |
| `maker`         | string                        | Display roaster / brand                                                                                                             |
| `averageRating` | number                        | Mean of review ratings, 2 dp                                                                                                        |
| `reviewCount`   | number                        | Count of reviews                                                                                                                    |
| `valuePer100g`  | `{ value, currency }` \| null | Cheapest observed price per 100g across reviews (currency of that review; not converted). Only when the product sets `pricePer100g` |
| `facts`         | object                        | Every `scope: 'item'` field, taking the most recent non-empty value                                                                 |
| `flavours`      | string[]                      | Union of review flavours                                                                                                            |
| `reviews`       | Review[]                      | Newest first                                                                                                                        |

**Normalization**: lowercase → strip diacritics → trim → collapse internal
whitespace. Used only for the identity key, not for display.

**Purchase vs intrinsic data**: `cost`, `weightGrams` and `currency` describe a
specific purchase, so they stay on the Review (shown on each review card). The
Item only exposes the derived `valuePer100g` for comparison.

**Brew vs intrinsic data**: how it was _prepared_ — brew method, grind (coffee),
water temperature / steep time / infusions (tea) and ratio — describes one brew
by one reviewer, not the item itself. Two people can prepare the same item very
differently, so these never merge into `facts`; they render on the individual
review card via the product's `reviewMeta()`.

**Best settings** (`bestSettings` in the config, coffee only): `item.bestSettings`
is `{ reviewId, rating, values }` with the recipe of the single best review
brewed with one of `bestSettings.methods`, or `null` when no such review records
any recipe field. Ranking is rating, then number of recorded fields, then
recency, then issue number. Values are copied whole from that one review, with
ratios normalized to `1:N` (`Unknown` counts as missing). The key is absent for
products without `bestSettings`. See specs/003-best-brew-settings.

## data/<product>.json (build artifact)

Copied to `dist/<product>/data/items.json` — a product-agnostic path, so the
shared SPA needs no per-product wiring. `source` is `github` for live issues,
`sample` or `sample-fallback` for the fixture; only `github` data gets review
link comments (specs/002-published-review-link).

```json
{
  "generatedAt": "2026-07-08T00:00:00Z",
  "buildId": "__BUILD_ID__",
  "product": "coffee",
  "source": "github",
  "itemCount": 2,
  "reviewCount": 3,
  "items": [ { "slug": "…", "name": "…", "maker": "…",
               "averageRating": 3.5, "reviewCount": 2,
               "valuePer100g": null,
               "facts": { }, "flavours": [], "reviews": [ ] } ]
}
```

## Presentation config

| Key                          | Drives                                                                                                                                                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `facts[]`                    | Ordered `<dl>` rows on the detail page. `{ special: 'valuePer100g' }` renders the derived value                                                                                                                                 |
| `badges[]`                   | Badges on a gallery card; a `flag` field renders its `label` when true                                                                                                                                                          |
| `filters[]`                  | Home controls: `maker`, `enum`, `rating`, `price` (with `bands`), `flags`                                                                                                                                                       |
| `reviewMeta(review, fmt)`    | The `·`-joined line under each review, shared by the SPA and the prerenderer                                                                                                                                                    |
| `theme.light` / `theme.dark` | Generated into `dist/<product>/theme.css`                                                                                                                                                                                       |
| `bestSettings`               | Optional "best settings" panel on the detail page (`title`, `methodField`, `methods`, `fields`)                                                                                                                                 |
| `brewGuide`                  | Optional external brew guide: feed at `feedPath` (readable cross-origin from `url` only), footer link by `name`, and a `linkLabel` deep link per item via `brewGuideUrl()` (query names in `params`, ratio only within `ratio`) |

Enum-valued facts and badges hide the `Unknown` placeholder; `flag` facts render
as `Yes` and are hidden when false.

## Brew-guide feed (`dist/<product><brewGuide.feedPath>`)

Built from the item data when the product declares `brewGuide`. A Cloudflare
Pages `_headers` rule sets `Access-Control-Allow-Origin` to the origin of
`brewGuide.url` for that path. Every product's `_headers` first detaches Pages'
default `Access-Control-Allow-Origin: *` on `/*`, so no other path is readable
cross-origin. For coffee the feed is
`https://coffee.ravensberg.org/api/v60-beans.json`:

```json
{
  "version": 1,
  "generatedAt": "2026-12-12T00:00:00Z",
  "beans": [{
    "slug": "wakuli-de-parade-x-wakuli-blend",
    "name": "De Parade x Wakuli Blend",
    "roaster": "Wakuli",
    "rating": 3.5,
    "ratio": 16,
    "grinder": "Kingrinder K6",
    "grindSetting": "100 clicks",
    "grindSize": "Medium",
    "url": "https://coffee.ravensberg.org/bean/wakuli-de-parade-x-wakuli-blend/"
  }]
}
```

The list key is `terms.items` and the maker key is `terms.maker`. `rating` is
the item's average. The recipe keys are the `bestSettings.fields` ids, and each
is omitted when missing. `ratio` is grams of water per gram, included only
within `brewGuide.ratio` (1:14–1:18 for coffee). Only items with best settings
are listed.
