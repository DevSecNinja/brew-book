# Implementation Plan: Brew-guide links

**Feature**: 004-brew-guide-links | **Spec**: ./spec.md | **Issue**: #135

## Summary

`brewGuide` in `products/coffee.js` gains the guide's display name, the button
label and the deep-link parameter names. A pure `brewGuideUrl(item, product)`
in `src/text.js` is the only place the link is built. Both renderers add the
button to the facts panel and the guide to the footer via `relatedLinks()`.
Tea declares no `brewGuide`, so nothing changes for it.

## Config (`products/coffee.js`)

```js
brewGuide: {
  name: 'V60 Brew Guide',
  linkLabel: 'Brew this on V60 ↗',
  url: 'https://v60.ravensberg.org',
  ratio: { min: 14, max: 18 },
  params: { ratio: 'ratio', name: 'bean', maker: 'roaster', maxLength: 80 },
  feedPath: '/api/v60-beans.json',   // from feature 003
},
```

## Design decisions

- **One builder.** `brewGuideUrl()` returns null unless the product has a
  `brewGuide` and the item has a review brewed with one of
  `bestSettings.methods`. It starts from `new URL('/', brewGuide.url)` and sets
  the parameters with `URLSearchParams`, so item text can only appear as
  encoded query values. The ratio comes from 003's `guideRatio()` and
  `formatRatio()`, so the link and the feed apply the same 1:14–1:18 rule.
- **Parameter order** is ratio, bean, roaster, matching the guide's Share link.
  `URLSearchParams` encodes `:` as `%3A`, which the guide decodes.
- **Footer.** `relatedLinks(product)` returns `relatedSite` followed by the
  guide, if any. Both footers join them with ", " and " and ", so tea keeps
  "Also visit Bean Book." exactly.
- **Actions row.** The website and guide buttons sit in a `.panel-actions`
  flex row, so they wrap on mobile. The CSS is structural only.

## Constitution check

- I (static): plain links; nothing fetched at runtime.
- II (dependencies): none.
- III (untrusted input): names are query values built by `URLSearchParams`.
  `safeUrl()` guards the SPA `href`, and `esc()` guards the prerendered one.
- V (accessible): real `<a>` links with visible text; the axe smoke test
  covers the button.
- VI (one core): nothing coffee-specific in `src/` or `scripts/`; every
  string and parameter name comes from the config.

## Files

- `products/coffee.js`: `name`, `linkLabel` and `params` on `brewGuide`.
- `src/text.js`: `brewGuideUrl()`, `relatedLinks()`.
- `src/views/item.js`, `src/app.js`, `scripts/build-site.js`: button and footer.
- `styles.css`: `.panel-actions`.
- `tests/brew-guide-link.test.js`, `tests/products.test.js`,
  `tests/a11y.test.js`, `tests/app.test.js`.
- `README.md`, `specs/001-bean-book-website/data-model.md`.
