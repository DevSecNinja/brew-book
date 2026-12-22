# ☕ Bean Book & 🍃 Leaf Book

**Untappd, but for coffee beans — and for tea.** Two hand-kept, offline-capable
review logs built from one shared core in this repository, sourced entirely from
GitHub Issues. No backend, no database.

| Site             | What         | Domain                                                 | Cloudflare project |
| ---------------- | ------------ | ------------------------------------------------------ | ------------------ |
| ☕ **Bean Book** | Coffee beans | [coffee.ravensberg.org](https://coffee.ravensberg.org) | `bean-book`        |
| 🍃 **Leaf Book** | Tea          | [tea.ravensberg.org](https://tea.ravensberg.org)       | `leaf-book`        |

## How it works

```text
You (or anyone) open a review issue    ──►  Owner closes it with the
   (a structured GitHub Issue Form:            `published` label
    bean-review.yml / tea-review.yml)                │
                                                     ▼
   CI fetches that product's published issues  ──►  parses + sanitizes +
   (closed + `published` + its form label)           aggregates into data/<product>.json
                                                     │
                                                     ▼
        build-site.js renders dist/<product>/  ──►  Cloudflare Pages project
```

- **Publishing is owner-moderated.** A review only appears once its issue is
  **closed** and carries the **`published`** label. Open or unlabeled
  submissions never reach a site.
- **Untappd-style aggregation.** Reviews of the same item (matched by a
  normalized maker + name) are grouped into one page showing the average rating
  and every individual review, each crediting its GitHub author.
- **Untrusted input is treated as hostile.** Everything from an issue is
  validated and sanitized at build time (enums checked, ratings snapped to the
  1–5 / 0.25 grid, `http(s)`-only URLs, HTML/entities stripped). The frontend
  only ever renders text via `textContent`.

## Submit a review

- ☕ [Bean Review issue](https://github.com/DevSecNinja/brew-book/issues/new?template=bean-review.yml)
- 🍃 [Tea Review issue](https://github.com/DevSecNinja/brew-book/issues/new?template=tea-review.yml)

Fill in the form. Once it's reviewed and published by the maintainer, it shows
up on the matching site.

## Publishing, updating & removing reviews

The build is **stateless**: every relevant event re-fetches _all_ reviews that
are **closed** and carry the **`published`** label, regenerates
`data/<product>.json` and redeploys. There is no "processed" marker to manage —
`published` is simply the on/off gate.

| I want to…                    | Do this                                                                                                                         | What happens                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Publish** a review          | Close the issue with the `published` label (the maintainer does this; valid submissions from the repo owner are auto-published) | The `closed`/`labeled` event triggers a rebuild and the item appears                                       |
| **Update** a published review | **Just edit the issue** (title or body). No need to reopen or touch labels                                                      | The `edited` event triggers a rebuild; the new content replaces the old on the next deploy                 |
| **Unpublish** a review        | Remove the `published` label, **or** reopen the issue                                                                           | The `unlabeled`/`reopened` event rebuilds; the item disappears (it no longer matches "closed + published") |

Changes go live once the **Pages** run finishes (~1–2 min) and the CDN
refreshes. A daily scheduled run and the manual **Run workflow** button are
backstops if an event is ever missed.

Once a review is live, that Pages run comments the **published review page**
URL on the review issue. Each issue gets one such comment, which is edited in
place if the page URL changes, so re-runs and the daily run add nothing.
Nothing is posted when the build or deploy fails, or for a review the live site
doesn't contain. The validation bot's auto-publish doesn't start a Pages run by
itself (`GITHUB_TOKEN` events never do), so right after publishing it
dispatches one, which deploys the review and posts its link.

> Editing a published (closed) issue does **not** re-run the validation bot —
> that only runs on review issues that aren't published yet.

## One core, two products

Everything product-specific lives in a single config module:

```text
products/coffee.js   # Bean Book: identity, palette, terminology, field schema
products/tea.js      # Leaf Book: same shape, different vocabulary
```

The config drives the whole pipeline — the issue parser reads sections by the
`label` of each field, the sanitizer enforces its type and whitelist, the
aggregator decides from `scope: 'item'` what is a fact about the item versus the
individual review, and both renderers build the page from `facts`, `badges`,
`filters` and `reviewMeta()`. **Adding a product means adding a config, an issue
form and an icon set — not touching the shared core.**

## Best V60 settings and the brew-guide feed

Each Bean Book page shows a **Best V60 settings** panel when a published
"V60 / Pour-over" review records a ratio or grind. The panel takes the whole
recipe from the single best of those reviews: highest rating, then the most
recorded settings, then the newest. The same data is published at
`https://coffee.ravensberg.org/api/v60-beans.json` for the
[V60 Brew Guide](https://v60.ravensberg.org). A generated Cloudflare Pages
`_headers` file sets that path's `Access-Control-Allow-Origin` to exactly
`https://v60.ravensberg.org`. Both sites' `_headers` also remove Cloudflare
Pages' default `Access-Control-Allow-Origin: *` from every other path, so
nothing else is readable cross-origin.
Bean pages with a pour-over review also get a **Brew this on V60 ↗** button. It
opens the guide with the bean's best ratio pre-set (only within 1:14–1:18) and
the bean and roaster named, and every Bean Book footer links to the guide.
Both are driven by `bestSettings` and `brewGuide` in
`products/coffee.js`; Leaf Book declares neither. See
[specs/003-best-brew-settings](./specs/003-best-brew-settings/spec.md) and
[specs/004-brew-guide-links](./specs/004-brew-guide-links/spec.md).

## MCP server (read-only)

`scripts/mcp-server.js` is a local **stdio** MCP server, so agents in Copilot
CLI, VS Code and other MCP clients can answer questions like "what ratio did I
use for this bean?" or "which teas did I rate highest?". It reads each site's
published `data/items.json` over HTTPS. It needs no token, opens no port and
writes nothing; there is no hosted endpoint. The fetched JSON is treated as
untrusted: every review goes through the build's sanitizer again, and the
items are rebuilt with the build's aggregator. See
[specs/005-mcp-server](./specs/005-mcp-server/spec.md).

```bash
npm ci                                   # installs the pinned MCP SDK
node scripts/mcp-server.js --help
node scripts/mcp-server.js --data-dir data   # offline: read data/<product>.json
```

| Tool                | Inputs                                                                          | Returns                                                                     |
| ------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `list_products`     | —                                                                               | Sites, vocabulary, and the review fields `draft_review` accepts             |
| `search_items`      | `product`, optional `query`, `maker`, `origin`, `flavour`, `minRating`, `limit` | Matching items, best rated first                                            |
| `get_item`          | `product`, `slug`                                                               | Facts, flavours, value per 100 g, best settings and every review            |
| `get_best_settings` | `product`, optional `slug`                                                      | The best V60 recipe and its brew-guide link (`not_supported` for Leaf Book) |
| `get_stats`         | `product`, optional `limit`                                                     | Counts, top rated, newest reviews, cheapest per 100 g                       |
| `draft_review`      | `product`, `fields` keyed by review field id                                    | A pre-filled review form link. Nothing is submitted                         |

`product` is `coffee` or `tea`. Every result carries `source` (data URL,
`generatedAt`, `buildId`). Failures are MCP tool errors with a prefix:
`invalid_input`, `not_found`, `not_supported`, `invalid_data`,
`upstream_error`, `limit_exceeded` or `internal_error`. The one exception is
input that breaks a tool's declared schema (an unknown `product`, or a
`limit` out of range). The MCP SDK rejects that before the tool runs, as an
error starting `MCP error -32602: Input validation error:`. Review text is
user-submitted content; the server tells agents to treat it as data.

**Copilot CLI**: add the server to `~/.copilot/mcp-config.json`, or run
`copilot mcp add`:

```json
{
  "mcpServers": {
    "brew-book": {
      "type": "local",
      "command": "node",
      "args": ["/absolute/path/to/brew-book/scripts/mcp-server.js"],
      "tools": ["*"]
    }
  }
}
```

**VS Code**: add it to `.vscode/mcp.json` in this repository, or to your user
MCP configuration with an absolute path:

```json
{
  "servers": {
    "brew-book": {
      "type": "stdio",
      "command": "node",
      "args": ["${workspaceFolder}/scripts/mcp-server.js"]
    }
  }
}
```

GUI clients may not inherit your shell's `PATH`; use the absolute path to
`node` if `node` isn't found. Run `npm ci` in the checkout first.

## Tech

- Vanilla HTML + CSS + ES modules. **Zero runtime dependencies** in the sites.
  The only `dependencies` are the official MCP SDK and its schema library
  (`zod`), pinned exactly, for the local MCP server.
- Offline **PWA** per site: web manifest + service worker (network-first for
  HTML/data, cache-first for assets, `BUILD_ID` cache-busting; commit hash shown
  in the footer).
- Data pipeline & tests in Node; **vitest** for unit + a11y tests.
- Deployed to **Cloudflare Pages** (one project per site). Both sites are tested
  and built once in this repo's own job — which is where the `GITHUB_TOKEN` for
  reading published issues lives — then handed to the shared
  [`DevSecNinja/.github`](https://github.com/DevSecNinja/.github) `pages.yml`
  reusable workflow as artifacts, which only deploys them.

## Local development

```bash
mise install          # provisions Node (and lint tooling)
npm ci                # install dev dependencies

npm run build         # build both sites into dist/coffee and dist/tea
npm run build:tea     # …or just one

npm start             # build + serve Bean Book at http://localhost:8080
npm run start:tea     # build + serve Leaf Book

npm test              # unit + accessibility tests (covers both products)
npx vitest run tests/sanitize.test.js            # one file
npx vitest run tests/format.test.js -t "grind"   # one test
```

`data/<product>.sample.json` holds a small fixture of raw issues so each site
renders locally without hitting the GitHub API. Set `GITHUB_TOKEN` to build from
the live published issues instead. `dist/` is generated and git-ignored;
`data/<product>.json` is committed.

Icons are drawn with a dependency-free PNG encoder — re-run
`node scripts/make-icons.js tea` only when the artwork changes.

## Adding a review field

The field schema is the contract, so a new field touches, in order:

1. the issue form (`.github/ISSUE_TEMPLATE/<product>-review.yml`)
2. the product config (`products/<product>.js`) — the `label` must match the
   form **verbatim**, and enum `options` must match the dropdown exactly
3. `facts` / `badges` / `filters` / `reviewMeta()` in that config, if it should
   be visible
4. `specs/001-bean-book-website/data-model.md`
5. tests, and the sample fixture in `data/<product>.sample.json`

`tests/products.test.js` enforces most of this automatically, including that
every field label and enum option exists in the issue form.

## Deployment setup

Both sites deploy to Cloudflare Pages. Repository secrets
`CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` must be set; the projects are
created automatically on first deploy. Custom domains
(`coffee.ravensberg.org`, `tea.ravensberg.org`) are attached in the Cloudflare
dashboard, so there is no `CNAME` file in the repo.

`.github/workflows/pages.yml` builds both sites in one job and uploads
`dist/coffee` and `dist/tea` as artifacts; two calls to the shared `pages.yml`
deploy them. **Pull requests build without a `GITHUB_TOKEN`**, so previews
render the committed sample fixtures rather than live issues — unreviewed code
never runs against the GitHub API.

## Project layout

```text
products/       # per-product config: identity, palette, field schema, display
src/            # shared frontend ES modules (views, router, safe DOM helpers)
scripts/        # build-data.js, build-site.js, notify-published.js + pure lib/ (parse, sanitize, aggregate, best-settings, review-link)
data/           # generated <product>.json + raw-issue sample fixtures
assets/icons/   # per-product PWA icons
styles.css      # shared structural CSS (palette is generated per product)
tests/          # vitest unit + a11y tests
specs/          # Spec Kit spec, plan, data model, tasks
.specify/       # Spec Kit constitution & templates
```

## License

MIT — see [LICENSE](./LICENSE).
