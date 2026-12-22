/**
 * Comment the published page URL on every review issue that is live on one
 * product's site.
 *
 * Runs after a production deploy. It first waits until the live site serves
 * this run's build (`data/items.json` carries the BUILD_ID it was stamped
 * with), so nothing is posted for a build that failed or never went live.
 * Then each review issue in that live data gets exactly one link comment:
 * created when missing, edited when the page URL changed, left alone
 * otherwise. Re-runs and scheduled rebuilds are therefore no-ops.
 *
 * Every deploy reconciles all reviews, not only the issue behind the event, so
 * a link that a run missed still comes with a later one. (The validation bot
 * publishes with GITHUB_TOKEN, whose events start no workflow, so it
 * dispatches the Pages workflow itself right after publishing.)
 *
 * Usage:
 *   GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo BUILD_ID=... \
 *     node scripts/notify-published.js coffee
 */

import { pathToFileURL } from 'node:url';
import { getProduct, PRODUCT_IDS } from '../products/index.js';
import { SITE_DATA_PATH, reviewLinks, commentBody, planComment } from './lib/review-link.js';

const API = 'https://api.github.com';
const defaultSleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * The site's live data once it serves `buildId`, or null if it never does.
 */
export async function fetchLiveData(product, buildId, {
  fetch = globalThis.fetch, sleep = defaultSleep, attempts = 10, delayMs = 15000, log = console,
} = {}) {
  // The query string keeps a CDN from answering with an older cached copy.
  const url = `${product.site.url}${SITE_DATA_PATH}?build=${encodeURIComponent(buildId)}`;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    let seen;
    try {
      const res = await fetch(url, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } });
      if (res.ok) {
        const data = await res.json();
        if (data?.buildId === buildId) return data;
        seen = `build ${data?.buildId}`;
      } else {
        seen = `HTTP ${res.status}`;
      }
    } catch (err) {
      seen = err.message;
    }
    log.log(`[notify] ${product.site.name} serves ${seen}, waiting for build ${buildId} (${attempt}/${attempts}).`);
    if (attempt < attempts) await sleep(delayMs);
  }
  return null;
}

/** Minimal GitHub REST client for issue comments. */
export function githubComments(repo, token, fetch = globalThis.fetch) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'brew-book-review-links',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  async function call(method, path, body) {
    const res = await fetch(`${API}/repos/${repo}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`GitHub API ${method} ${path}: ${res.status} ${await res.text()}`);
    return res.json();
  }
  return {
    async list(issue) {
      // Read to the end: stopping early could miss the marker and duplicate it.
      const all = [];
      for (let page = 1; ; page += 1) {
        const batch = await call('GET', `/issues/${issue}/comments?per_page=100&page=${page}`);
        if (!Array.isArray(batch)) break;
        all.push(...batch);
        if (batch.length < 100) break;
      }
      return all;
    },
    create: (issue, body) => call('POST', `/issues/${issue}/comments`, { body }),
    update: (id, body) => call('PATCH', `/issues/comments/${id}`, { body }),
  };
}

/**
 * @returns {Promise<{status:'not-live'|'done', results:object[]}>}
 */
export async function notifyPublished({
  product, repo, token, buildId, botLogin = 'github-actions[bot]',
  fetch = globalThis.fetch, sleep, attempts, delayMs, log = console,
}) {
  const data = await fetchLiveData(product, buildId, { fetch, sleep, attempts, delayMs, log });
  if (!data) {
    log.warn(`::warning::${product.site.name} never served build ${buildId}; no review links posted.`);
    return { status: 'not-live', results: [] };
  }
  const links = reviewLinks(data, product, repo);
  if (links.length === 0) log.log(`[notify] ${product.site.name}: no live reviews from ${repo} (source: ${data.source}).`);

  const github = githubComments(repo, token, fetch);
  const results = [];
  for (const { issue, url } of links) {
    const body = commentBody(product, url);
    const plan = planComment(await github.list(issue), body, botLogin);
    if (plan.action === 'create') await github.create(issue, body);
    if (plan.action === 'update') await github.update(plan.id, body);
    log.log(`[notify] #${issue}: ${plan.action} ${url}`);
    results.push({ issue, url, action: plan.action });
  }
  return { status: 'done', results };
}

async function main() {
  const id = process.argv[2];
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, BUILD_ID: buildId } = process.env;
  if (!id || !token || !repo || !buildId) {
    console.error(`Usage: GITHUB_TOKEN=… GITHUB_REPOSITORY=owner/repo BUILD_ID=… node scripts/notify-published.js <${PRODUCT_IDS.join('|')}>`);
    process.exit(1);
  }
  await notifyPublished({ product: getProduct(id), repo, token, buildId });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('[notify] fatal:', err);
    process.exit(1);
  });
}
