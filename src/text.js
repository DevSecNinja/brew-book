/**
 * Pure text formatters — no DOM, no imports.
 *
 * Shared by the SPA (src/views/*), the prerenderer (scripts/build-site.js) and
 * the product configs, so a value is never formatted two different ways.
 */

/** "3.50" */
export function formatRating(n) {
  return Number(n).toFixed(2);
}

const CURRENCY_BEFORE = new Set(['$', '\u00a3', '\u20ac', '\u00a5', 'A$', 'C$']);

/** "€12.90" or "12.90 kr" depending on symbol convention. */
export function formatCost(cost, currency) {
  if (cost == null) return null;
  const amount = Number(cost).toFixed(2);
  const symbol = currency?.symbol ?? currency?.code ?? '';
  if (!symbol) return amount;
  return CURRENCY_BEFORE.has(symbol) ? `${symbol}${amount}` : `${amount} ${symbol}`;
}

/** "250 g" */
export function formatWeight(g) {
  return g == null ? null : `${g} g`;
}

/** "€4.60 / 100g" from a { value, currency } object. */
export function formatValuePer100g(v) {
  if (!v || v.value == null) return null;
  const price = formatCost(v.value, v.currency);
  return price == null ? null : `${price} / 100g`;
}

/** "8 Jul 2026" */
export function formatDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "1 review" / "3 reviews" */
export function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** Where a visitor goes to submit a review for this product. */
export function newReviewUrl(product) {
  return `${product.site.repoUrl}/issues/new?template=${product.issue.template}`;
}

/**
 * Water per unit of coffee/leaf from a sanitized `a:b` ratio, to one decimal:
 * "1:16" -> 16, "15:250" -> 16.7. Null when it isn't a usable ratio.
 */
export function ratioToWater(ratio) {
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(ratio ?? ''));
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (!(a > 0) || !(b > 0)) return null;
  return Math.round((b / a) * 10) / 10;
}

/** "1:16" / "1:16.5" from the water figure. */
export function formatRatio(water) {
  return water == null ? null : `1:${water}`;
}

/**
 * The water figure of a ratio when a brew guide accepts it (`range` is
 * `{ min, max }`, inclusive), otherwise null.
 */
export function guideRatio(ratio, range) {
  const water = ratioToWater(ratio);
  if (water == null || !range) return null;
  return water >= range.min && water <= range.max ? water : null;
}

/**
 * Ordered `{ label, value }` rows for an item's best-settings panel, shared by
 * the SPA and the prerenderer. Empty when the product or item has none.
 */
export function bestSettingsRows(item, product) {
  const config = product?.bestSettings;
  const values = item?.bestSettings?.values;
  if (!config || !values) return [];
  return config.fields
    .filter((entry) => values[entry.field] != null && values[entry.field] !== '')
    .map((entry) => ({ label: entry.label, value: String(values[entry.field]) }));
}

/** The line under the best-settings panel: which review the values came from. */
export function bestSettingsNote(item) {
  const rating = item?.bestSettings?.rating;
  return rating == null ? null : `From the best-rated review that recorded them (${formatRating(rating)}).`;
}

/**
 * The only place a brew-guide deep link is built (specs/004-brew-guide-links):
 * `<brewGuide.url>/?ratio=1:N&bean=…&roaster=…`, with the query names from
 * `brewGuide.params`. Null unless the item has a review brewed with one of
 * `bestSettings.methods`. The ratio is the item's best one, and only when the
 * guide accepts it; item text is only ever an encoded query value.
 */
export function brewGuideUrl(item, product) {
  const guide = product?.brewGuide;
  const config = product?.bestSettings;
  if (!guide?.params || !config || !item) return null;
  const brewed = (item.reviews ?? []).some((r) => config.methods.includes(r?.[config.methodField]));
  if (!brewed) return null;

  const { params } = guide;
  const clip = (s) => Array.from(String(s)).slice(0, params.maxLength).join('').trim();
  const url = new URL('/', guide.url);
  const water = guideRatio(item.bestSettings?.values?.ratio, guide.ratio);
  if (water != null) url.searchParams.set(params.ratio, formatRatio(water));
  const name = item.name ? clip(item.name) : '';
  // The guide ignores the maker unless the name is present too.
  if (name) {
    url.searchParams.set(params.name, name);
    const maker = item.maker ? clip(item.maker) : '';
    if (maker) url.searchParams.set(params.maker, maker);
  }
  return url.href;
}

/** Sites the footer points to: the sister site, then the brew guide if any. */
export function relatedLinks(product) {
  const guide = product?.brewGuide;
  return [
    product?.site?.relatedSite,
    guide?.name ? { name: guide.name, url: guide.url } : null,
  ].filter(Boolean);
}

/** The separator before the i-th of n names: "", ", " or " and ". */
export function listSeparator(i, n) {
  if (i === 0) return '';
  return i === n - 1 ? ' and ' : ', ';
}

/** Initials for an avatar fallback. */
export function initials(text) {
  return String(text ?? '?')
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

/**
 * The formatter bundle handed to product config hooks (`reviewMeta`), so the
 * configs stay import-free and can be copied verbatim into the deployed site.
 */
export const fmt = {
  rating: formatRating,
  cost: formatCost,
  weight: formatWeight,
  valuePer100g: formatValuePer100g,
  date: formatDate,
};
