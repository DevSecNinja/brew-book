/**
 * Link each published review issue to its page on the live site.
 *
 * Pure and product-agnostic: the URL comes from the product config and the
 * same `itemPath()` the prerenderer uses for the page's canonical URL, so the
 * comment can never point somewhere the site doesn't.
 */

import { itemPath } from '../../src/seo.js';

/** Hidden marker that identifies the link comment on a review issue. */
export const MARKER = '<!-- brew-book:published-review-link -->';

/** Where build-site.js publishes the generated data on every site. */
export const SITE_DATA_PATH = '/data/items.json';

/** Canonical page URL of an item, e.g. "https://coffee.ravensberg.org/bean/x/". */
export function reviewUrl(item, product) {
  return `${product.site.url}${itemPath(item, product)}`;
}

/**
 * Every review issue in a deployed data file, with its item's page URL.
 * Returns nothing unless the data was built from live issues for this
 * product: a sample fixture reuses real issue numbers.
 *
 * @param {object} data the site's data/items.json
 * @param {object} product product config
 * @param {string} repo "owner/name" the reviews were read from
 * @returns {{issue:number, url:string}[]} ordered by issue number
 */
export function reviewLinks(data, product, repo) {
  if (!data || data.product !== product.id || data.source !== 'github') return [];
  const issueBase = `https://github.com/${repo}/issues/`;
  const links = new Map();
  for (const item of Array.isArray(data.items) ? data.items : []) {
    if (typeof item?.slug !== 'string' || !/^[a-z0-9-]+$/.test(item.slug)) continue;
    for (const review of Array.isArray(item.reviews) ? item.reviews : []) {
      const issue = review?.id;
      if (!Number.isInteger(issue) || issue < 1 || review.url !== `${issueBase}${issue}`) continue;
      links.set(issue, reviewUrl(item, product));
    }
  }
  return [...links]
    .map(([issue, url]) => ({ issue, url }))
    .sort((a, b) => a.issue - b.issue);
}

/** The link comment. Only config values and the slug-built URL go in it. */
export function commentBody(product, url) {
  return `${MARKER}\n**Published review page** on ${product.site.name}: ${url}\n\n`
    + 'This link is kept up to date if the page moves.\n';
}

const normalizeBody = (body) => String(body).replace(/\r\n?/g, '\n').trim();

/**
 * Decide what to do with an issue's comments so it carries exactly one link
 * comment with `body`. Only comments by `botLogin` count, so nobody can pin or
 * block the link by pasting the marker into a comment of their own.
 *
 * @returns {{action:'create'}|{action:'update'|'none', id:number}}
 */
export function planComment(comments, body, botLogin) {
  const ours = (Array.isArray(comments) ? comments : []).find((c) => c?.user?.login === botLogin
    && typeof c.body === 'string' && c.body.includes(MARKER));
  if (!ours) return { action: 'create' };
  if (normalizeBody(ours.body) === normalizeBody(body)) return { action: 'none', id: ours.id };
  return { action: 'update', id: ours.id };
}
