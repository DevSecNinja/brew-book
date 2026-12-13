/**
 * Load one product's published data for the MCP server and rebuild trusted
 * items from it (specs/005-mcp-server).
 *
 * The fetched JSON is untrusted: only its reviews are used, each one is run
 * through the build's own sanitizeReview(), and items are rebuilt with the
 * build's aggregate(). Nothing else from the file (averages, facts, best
 * settings) is trusted.
 */

import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { sanitizeReview, cleanText, plainNumber, numericInput } from './sanitize.js';
import { aggregate, slugify } from './aggregate.js';

export const LIMITS = {
  bytes: 4 * 1024 * 1024,
  timeoutMs: 10_000,
  items: 5000,
  reviewsPerItem: 1000,
};

/** A failure with a stable prefix the server reports as a tool error. */
export class DataError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

/** Where a product's published data lives. */
export function dataUrl(product) {
  return new URL('/data/items.json', product.site.url).href;
}

async function readCapped(body, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > limit) throw new DataError('limit_exceeded', `Published data is larger than ${limit} bytes.`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Fetch `<site.url>/data/items.json`: https only, no redirects, no
 * credentials, bounded in time and size.
 */
export async function fetchPublished(product, { fetchImpl = fetch, limits = LIMITS } = {}) {
  const url = dataUrl(product);
  if (!url.startsWith('https://')) throw new DataError('upstream_error', `Refusing non-HTTPS data URL ${url}.`);
  const signal = AbortSignal.timeout(limits.timeoutMs);
  // fetch() resolves on headers, so the body read must share the same handling.
  try {
    const res = await fetchImpl(url, {
      redirect: 'error',
      credentials: 'omit',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) throw new DataError('upstream_error', `${url} answered HTTP ${res.status}.`);
    const declared = Number(res.headers?.get?.('content-length'));
    if (declared > limits.bytes) throw new DataError('limit_exceeded', `Published data is larger than ${limits.bytes} bytes.`);
    const text = res.body ? await readCapped(res.body, limits.bytes) : await res.text();
    return { text, origin: url };
  } catch (err) {
    if (err instanceof DataError) throw err;
    if (err?.name === 'TimeoutError' || signal.aborted) {
      throw new DataError('limit_exceeded', `Fetching ${url} took longer than ${limits.timeoutMs} ms.`);
    }
    throw new DataError('upstream_error', `Could not fetch ${url} (${err?.message ?? err}).`);
  }
}

/** Read `<dataDir>/<product.id>.json`, the repo's `data/` layout. */
export async function readLocal(product, dataDir, { limits = LIMITS } = {}) {
  const file = join(dataDir, `${product.id}.json`);
  let info;
  try {
    info = await stat(file);
  } catch {
    throw new DataError('upstream_error', `No data file at ${file}.`);
  }
  if (!info.isFile()) throw new DataError('upstream_error', `${file} is not a file.`);
  if (info.size > limits.bytes) throw new DataError('limit_exceeded', `${file} is larger than ${limits.bytes} bytes.`);
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (err) {
    throw new DataError('upstream_error', `Could not read ${file} (${err?.code ?? err?.message ?? err}).`);
  }
  return { text, origin: file };
}

/**
 * Stored text was already entity-decoded by the build. Escaping "&" makes the
 * sanitizer's single decode pass a no-op, so a literal "&amp;" stays as it is.
 */
const reencode = (v) => (typeof v === 'string' ? v.replaceAll('&', '&amp;') : v);

/** A stored (sanitized) review mapped back to the raw shape sanitizeReview() reads. */
function toRaw(stored, product) {
  const raw = {
    id: stored.id,
    url: reencode(stored.url),
    submittedAt: reencode(stored.submittedAt),
    author: stored.author && typeof stored.author === 'object'
      ? { login: stored.author.login, avatarUrl: stored.author.avatarUrl, profileUrl: stored.author.profileUrl }
      : {},
  };
  for (const field of product.fields) {
    const value = stored[field.id];
    if (value == null) continue;
    switch (field.type) {
      case 'flag':
        raw[field.id] = value === true;
        break;
      case 'checklist':
        raw[field.id] = Array.isArray(value) ? value.filter((v) => typeof v === 'string').map(reencode) : [];
        break;
      case 'currency':
        raw[field.id] = typeof value === 'object' ? value.code : value;
        break;
      case 'list':
        // Lists are re-cleaned element by element after sanitizing.
        break;
      case 'rating':
      case 'number':
        // Bounds first: the text parsers would turn -4 into 4.
        raw[field.id] = typeof value === 'number' ? numericInput(field, value) : reencode(value);
        break;
      default:
        raw[field.id] = typeof value === 'number' ? plainNumber(value) : reencode(value);
    }
    if (typeof raw[field.id] !== 'string' && !['flag', 'checklist', 'list'].includes(field.type)) {
      delete raw[field.id];
    }
  }
  return raw;
}

function resanitize(stored, product) {
  if (!stored || typeof stored !== 'object') return null;
  const review = sanitizeReview(toRaw(stored, product), product);
  if (!review) return null;
  for (const field of product.fields.filter((f) => f.type === 'list')) {
    const values = Array.isArray(stored[field.id]) ? stored[field.id] : [];
    review[field.id] = values.map((v) => cleanText(reencode(v))).filter(Boolean).slice(0, field.maxItems ?? 20);
  }
  return review;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Longest slug the build can produce: 200-char maker + "-" + 200-char name, plus a "-N" suffix. */
export const MAX_SLUG = 420;

/**
 * Rebuild trusted items from untrusted published JSON.
 * @returns {{generatedAt:string|null, buildId:string|null, items:object[]}}
 */
export function rebuildItems(json, product, { limits = LIMITS } = {}) {
  let data;
  try {
    data = typeof json === 'string' ? JSON.parse(json) : json;
  } catch {
    throw new DataError('invalid_data', 'Published data is not valid JSON.');
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.items)) {
    throw new DataError('invalid_data', 'Published data has no items array.');
  }
  if (data.items.length > limits.items) {
    throw new DataError('limit_exceeded', `Published data lists more than ${limits.items} items.`);
  }

  // Pool every review and aggregate once, as the build does: an item that
  // mixes identities is split rather than truncated, and a review listed twice
  // (same issue number) counts once.
  const reviews = [];
  const claims = new Map();
  const seen = new Set();
  for (const published of data.items) {
    if (!published || typeof published !== 'object' || !Array.isArray(published.reviews)) continue;
    if (published.reviews.length > limits.reviewsPerItem) {
      throw new DataError('limit_exceeded', `A published item lists more than ${limits.reviewsPerItem} reviews.`);
    }
    const claimed = typeof published.slug === 'string' && SLUG.test(published.slug) ? published.slug : null;
    for (const stored of published.reviews) {
      const review = resanitize(stored, product);
      if (!review) continue;
      if (review.id != null) {
        if (seen.has(review.id)) continue;
        seen.add(review.id);
      }
      reviews.push(review);
      if (claimed) claims.set(review, claimed);
    }
  }
  const items = aggregate(reviews, product);
  // Pooling can merge or split the published buckets, so re-check the limits.
  if (items.length > limits.items) {
    throw new DataError('limit_exceeded', `Published data has more than ${limits.items} items.`);
  }
  if (items.some((item) => item.reviews.length > limits.reviewsPerItem)) {
    throw new DataError('limit_exceeded', `A published item has more than ${limits.reviewsPerItem} reviews.`);
  }

  // Keep a published slug only when it is this item's own slug or a "-N" duplicate of it.
  const used = new Set();
  const unclaimed = [];
  for (const item of items) {
    const base = slugify(item.maker, item.name, product.terms.item);
    const fits = (s) => s.length <= MAX_SLUG
      && (s === base || (s.startsWith(`${base}-`) && /^\d+$/.test(s.slice(base.length + 1))));
    const claim = item.reviews.map((r) => claims.get(r)).find((s) => s && fits(s) && !used.has(s));
    if (claim) {
      item.slug = claim;
      used.add(claim);
    } else {
      unclaimed.push(item);
    }
  }
  for (const item of unclaimed) {
    let slug = item.slug;
    for (let n = 2; used.has(slug); n += 1) slug = `${item.slug}-${n}`;
    item.slug = slug;
    used.add(slug);
  }
  for (const item of items) delete item.key;

  items.sort((a, b) => {
    if (b.averageRating !== a.averageRating) return b.averageRating - a.averageRating;
    if (b.reviewCount !== a.reviewCount) return b.reviewCount - a.reviewCount;
    return a.name.localeCompare(b.name);
  });

  const meta = (v) => cleanText(typeof v === 'string' ? v : '', 100);
  return { generatedAt: meta(data.generatedAt), buildId: meta(data.buildId), items };
}

/**
 * Load one product's trusted items: from `dataDir` when given, else from the
 * live site.
 */
export async function loadItems(product, { dataDir = null, fetchImpl = fetch, limits = LIMITS } = {}) {
  const { text, origin } = dataDir
    ? await readLocal(product, dataDir, { limits })
    : await fetchPublished(product, { fetchImpl, limits });
  const { generatedAt, buildId, items } = rebuildItems(text, product, { limits });
  return { source: { origin, generatedAt, buildId, retrievedAt: new Date().toISOString() }, items };
}
