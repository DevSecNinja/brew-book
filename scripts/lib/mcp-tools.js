/**
 * The MCP server's read tools (specs/005-mcp-server). Pure functions over the
 * trusted items from mcp-data.js; every product-specific word, field and URL
 * comes from the product config.
 */

import { fieldByRole } from './sanitize.js';
import { normalize } from './aggregate.js';
import { DataError } from './mcp-data.js';
import { itemPath } from '../../src/seo.js';
import { bestSettingsRows, brewGuideUrl, formatValuePer100g } from '../../src/text.js';

const shown = (v) => v != null && v !== '' && v !== 'Unknown' && v !== false
  && !(Array.isArray(v) && v.length === 0);

const pageUrl = (item, product) => `${product.site.url}${itemPath(item, product)}`;

function compactFacts(facts) {
  return Object.fromEntries(Object.entries(facts ?? {}).filter(([, v]) => shown(v)));
}

/** What a list result shows per item. */
export function itemSummary(item, product) {
  return {
    slug: item.slug,
    name: item.name,
    maker: item.maker,
    averageRating: item.averageRating,
    reviewCount: item.reviewCount,
    facts: compactFacts(item.facts),
    flavours: item.flavours,
    url: pageUrl(item, product),
  };
}

/** A review as the site shows it: no avatar, only declared non-item fields. */
function reviewView(review, product) {
  const skip = new Set(['name', 'maker']);
  const out = {
    id: review.id,
    issueUrl: review.url,
    submittedAt: review.submittedAt,
    author: review.author?.login ?? null,
  };
  for (const field of product.fields) {
    if (field.scope === 'item' || skip.has(field.role)) continue;
    const value = review[field.id];
    if (!shown(value)) continue;
    out[field.id] = field.type === 'currency' ? value.code : value;
  }
  return out;
}

/** Longest slug the build can produce: 200-char maker + "-" + 200-char name, plus a "-N" suffix. */
export const MAX_SLUG = 420;

function findItem(items, slug) {
  if (typeof slug !== 'string' || slug.length > MAX_SLUG || !/^[a-z0-9-]+$/.test(slug)) {
    throw new DataError('invalid_input', 'slug must be lowercase letters, digits and dashes (from search_items).');
  }
  const item = items.find((i) => i.slug === slug);
  if (!item) throw new DataError('not_found', `No published item with slug "${slug}".`);
  return item;
}

/**
 * Products, vocabulary and the review fields a draft can use.
 * @param {object[]} products
 * @param {Map<string, object>} forms - parsed issue form per product id
 */
export function listProducts(products, forms) {
  return products.map((product) => {
    const form = forms.get(product.id);
    const formType = (label) => form?.fields.find((f) => f.label === label)?.type ?? null;
    const formRequired = (label) => Boolean(form?.fields.find((f) => f.label === label)?.required);
    return {
      id: product.id,
      name: product.site.name,
      url: product.site.url,
      terms: { item: product.terms.item, items: product.terms.items, maker: product.terms.maker },
      bestSettings: Boolean(product.bestSettings),
      brewGuide: product.brewGuide ? { name: product.brewGuide.name ?? null, url: product.brewGuide.url } : null,
      pricePer100g: Boolean(product.pricePer100g),
      reviewFields: product.fields.map((f) => ({
        id: f.id,
        label: f.label,
        type: f.type,
        required: Boolean(f.required) || formRequired(f.label),
        ...(f.options ? { options: f.options } : {}),
        prefill: formType(f.label) !== 'checkboxes',
      })),
    };
  });
}

/**
 * Literal, case-insensitive search over name, maker, facts and flavours, with
 * exact filters. Results keep the site's order.
 */
export function searchItems(items, product, {
  query = '', maker = null, origin = null, flavour = null, minRating = null, limit = 20,
} = {}) {
  const q = normalize(query);
  const originField = fieldByRole(product, 'origin');
  const matches = items.filter((item) => {
    if (maker && normalize(item.maker) !== normalize(maker)) return false;
    if (flavour && !item.flavours.some((f) => normalize(f) === normalize(flavour))) return false;
    if (minRating != null && item.averageRating < minRating) return false;
    if (origin) {
      const values = originField ? [item.facts?.[originField.id]].flat().filter(Boolean) : [];
      if (!values.some((v) => normalize(v) === normalize(origin))) return false;
    }
    if (!q) return true;
    const hay = [item.name, item.maker, ...Object.values(item.facts ?? {}).flat(), ...item.flavours]
      .filter((v) => typeof v === 'string')
      .map(normalize)
      .join('\n');
    return hay.includes(q);
  });
  return { total: matches.length, items: matches.slice(0, limit).map((i) => itemSummary(i, product)) };
}

/** One item with its facts, derived values and reviews. */
export function getItem(items, product, slug) {
  const item = findItem(items, slug);
  return {
    ...itemSummary(item, product),
    valuePer100g: item.valuePer100g
      ? { ...item.valuePer100g, currency: item.valuePer100g.currency?.code ?? null, text: formatValuePer100g(item.valuePer100g) }
      : null,
    ...(product.bestSettings ? { bestSettings: bestSettingsView(item, product) } : {}),
    reviews: item.reviews.map((r) => reviewView(r, product)),
  };
}

function bestSettingsView(item, product) {
  return {
    title: product.bestSettings.title,
    fromReviewRating: item.bestSettings?.rating ?? null,
    fromReviewId: item.bestSettings?.reviewId ?? null,
    settings: bestSettingsRows(item, product),
    brewGuideUrl: brewGuideUrl(item, product),
  };
}

/** Throws `not_supported` unless the product has best settings. */
export function requireBestSettings(product) {
  if (!product.bestSettings) {
    throw new DataError('not_supported', `${product.site.name} has no best brew settings.`);
  }
}

/** Feature-003 best settings for one item, or every item that has them. */
export function getBestSettings(items, product, slug = null) {
  requireBestSettings(product);
  const view = (item) => ({
    slug: item.slug,
    name: item.name,
    maker: item.maker,
    averageRating: item.averageRating,
    url: pageUrl(item, product),
    ...bestSettingsView(item, product),
  });
  if (slug != null) return view(findItem(items, slug));
  const withSettings = items.filter((i) => i.bestSettings);
  return { total: withSettings.length, items: withSettings.map(view) };
}

/** Counts, top rated, newest reviews and the cheapest value per 100 g. */
export function getStats(items, product, { limit = 5 } = {}) {
  const reviews = items.flatMap((item) => item.reviews.map((review) => ({ item, review })));
  const time = (r) => Date.parse(r.submittedAt ?? '') || 0;
  const recent = [...reviews]
    .sort((a, b) => time(b.review) - time(a.review) || (b.review.id ?? 0) - (a.review.id ?? 0))
    .slice(0, limit)
    .map(({ item, review }) => ({
      slug: item.slug,
      name: item.name,
      maker: item.maker,
      rating: review.rating,
      submittedAt: review.submittedAt,
      author: review.author?.login ?? null,
      issueUrl: review.url,
    }));
  const stats = {
    itemCount: items.length,
    reviewCount: reviews.length,
    topRated: items.slice(0, limit).map((i) => itemSummary(i, product)),
    recentReviews: recent,
  };
  if (product.pricePer100g) {
    stats.bestValue = items
      .filter((i) => i.valuePer100g)
      .sort((a, b) => a.valuePer100g.value - b.valuePer100g.value)
      .slice(0, limit)
      .map((i) => ({
        slug: i.slug,
        name: i.name,
        maker: i.maker,
        valuePer100g: i.valuePer100g.value,
        currency: i.valuePer100g.currency?.code ?? null,
        text: formatValuePer100g(i.valuePer100g),
      }));
    stats.bestValueNote = 'Currencies are not converted.';
  }
  return stats;
}
