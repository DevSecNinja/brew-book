import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
import { rebuildItems, fetchPublished, loadItems, dataUrl, LIMITS } from '../scripts/lib/mcp-data.js';
import { buildDataset } from '../scripts/build-data.js';
import { coffee, tea, review } from './helpers.js';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});

const published = (product) => {
  const issues = JSON.parse(readFileSync(product.data.sample, 'utf8'));
  return JSON.parse(JSON.stringify({ generatedAt: '2026-12-12T00:00:00Z', buildId: 'abc', items: buildDataset(issues, product).items }));
};

describe('rebuildItems', () => {
  it.each([coffee, tea])('rebuilds the published items exactly ($id)', (product) => {
    const data = published(product);
    const { items, generatedAt, buildId } = rebuildItems(JSON.stringify(data), product);
    expect(generatedAt).toBe('2026-12-12T00:00:00Z');
    expect(buildId).toBe('abc');
    const strip = ({ key, ...rest }) => rest;
    expect(items).toEqual(data.items.map(strip));
  });

  it('re-sanitizes hostile reviews and recomputes everything else', () => {
    const good = review({ id: 1, name: 'Guji', maker: 'Wakuli', rating: 3, notes: 'ok <script>alert(1)</script>', ratio: '1:16' });
    const items = [
      {
        slug: 'wakuli-guji', averageRating: 5, facts: { roastType: 'Hacked' },
        bestSettings: { values: { ratio: '1:2' } },
        reviews: [
          good,
          { ...good, id: 2, rating: 9 },
          { ...good, id: 3, url: 'javascript:alert(1)', website: 'javascript:alert(1)', author: { login: '<b>x</b>', avatarUrl: 'http://evil' } },
          'not a review',
        ],
      },
      { slug: 'evil', reviews: [review({ id: 4, name: 'Other', maker: 'Friedhats' })] },
      { slug: 'wakuli-guji', reviews: [good] },
      null,
      { slug: 'no-reviews' },
    ];
    const { items: out } = rebuildItems({ items }, coffee);
    expect(out.map((i) => i.slug)).toEqual(['friedhats-other', 'wakuli-guji']);
    const bean = out.find((i) => i.slug === 'wakuli-guji');
    expect(bean.reviewCount).toBe(2);
    expect(bean.averageRating).toBe(3);
    expect(bean.facts.roastType).toBe('Filter');
    expect(bean.bestSettings.values.ratio).toBe('1:16');
    expect(bean.reviews.map((r) => r.notes)).toEqual(['ok alert(1)', 'ok alert(1)']);
    const hostile = bean.reviews.find((r) => r.id === 3);
    expect(hostile.url).toBeNull();
    expect(hostile.website).toBeNull();
    expect(hostile.author.login).toBeNull();
    expect(hostile.author.avatarUrl).toBeNull();
  });

  it('keeps a published duplicate suffix but nothing else', () => {
    const r = review({ name: 'Guji', maker: 'Wakuli' });
    expect(rebuildItems({ items: [{ slug: 'wakuli-guji-2', reviews: [r] }] }, coffee).items[0].slug).toBe('wakuli-guji-2');
    expect(rebuildItems({ items: [{ slug: 'wakuli-guji-x', reviews: [r] }] }, coffee).items[0].slug).toBe('wakuli-guji');
    const overlong = `wakuli-guji-${'1'.repeat(421)}`;
    expect(rebuildItems({ items: [{ slug: overlong, reviews: [r] }] }, coffee).items[0].slug).toBe('wakuli-guji');
  });

  it('does not decode entities or reinterpret numbers a second time', () => {
    const stored = review({
      name: 'Rock &amp; Roll', maker: 'Wakuli', origins: ['A &lt;b&gt; B'], rating: 3, cost: 0.0000001,
    });
    const [item] = rebuildItems({ items: [{ slug: 'wakuli-rock-amp-roll', reviews: [stored] }] }, coffee).items;
    expect(item.name).toBe('Rock &amp; Roll');
    expect(item.slug).toBe('wakuli-rock-amp-roll');
    expect(item.facts.origins).toEqual(['A &lt;b&gt; B']);
    expect(item.reviews[0].cost).toBe(0.0000001);
    // A hostile negative rating is rejected, not flipped to 4.
    expect(rebuildItems({ items: [{ reviews: [review({ rating: -4 })] }] }, coffee).items).toEqual([]);
  });

  it('splits an item that mixes identities instead of dropping reviews', () => {
    const mixed = {
      items: [{
        slug: 'wakuli-guji',
        reviews: [
          review({ id: 1, name: 'Guji', maker: 'Wakuli', rating: 4 }),
          review({ id: 2, name: 'Parade', maker: 'Wakuli', rating: 2 }),
        ],
      }],
    };
    const { items } = rebuildItems(mixed, coffee);
    expect(items.map((i) => [i.slug, i.reviewCount, i.averageRating])).toEqual([
      ['wakuli-guji', 1, 4],
      ['wakuli-parade', 1, 2],
    ]);
  });

  it('rejects data that is not an items file', () => {
    expect(() => rebuildItems('{', coffee)).toThrow(/^invalid_data/);
    expect(() => rebuildItems({ items: {} }, coffee)).toThrow(/^invalid_data/);
    expect(() => rebuildItems({ items: [] }, coffee, { limits: { ...LIMITS, items: -1 } })).toThrow(/^limit_exceeded/);
    const tooMany = { items: [{ slug: 'x', reviews: [review(), review({ id: 2 })] }] };
    expect(() => rebuildItems(tooMany, coffee, { limits: { ...LIMITS, reviewsPerItem: 1 } })).toThrow(/^limit_exceeded/);
    // Two buckets within the limit that merge into one item over it.
    const split = { items: [{ slug: 'a', reviews: [review({ id: 1 })] }, { slug: 'b', reviews: [review({ id: 2 })] }] };
    expect(() => rebuildItems(split, coffee, { limits: { ...LIMITS, reviewsPerItem: 1 } })).toThrow(/^limit_exceeded/);
    // One bucket within the item limit that splits into more items than allowed.
    const mixed = { items: [{ slug: 'a', reviews: [review({ id: 1 }), review({ id: 2, name: 'Other' })] }] };
    expect(() => rebuildItems(mixed, coffee, { limits: { ...LIMITS, items: 1 } })).toThrow(/^limit_exceeded/);
  });
});

describe('fetchPublished', () => {
  const response = (body, { status = 200, headers = {} } = {}) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    body: (async function* chunks() {
      yield Buffer.from(body);
    })(),
  });

  it('reads the site data over https without redirects or credentials', async () => {
    let seen;
    const { text, origin } = await fetchPublished(coffee, {
      fetchImpl: async (url, init) => {
        seen = { url, init };
        return response('{"items":[]}');
      },
    });
    expect(text).toBe('{"items":[]}');
    expect(origin).toBe('https://coffee.ravensberg.org/data/items.json');
    expect(seen.url).toBe(dataUrl(coffee));
    expect(seen.init.redirect).toBe('error');
    expect(seen.init.credentials).toBe('omit');
  });

  it('fails explicitly on errors, oversize bodies and timeouts', async () => {
    const small = { ...LIMITS, bytes: 4 };
    await expect(fetchPublished(coffee, { fetchImpl: async () => response('', { status: 500 }) }))
      .rejects.toThrow(/^upstream_error: .*HTTP 500/);
    await expect(fetchPublished(coffee, { fetchImpl: async () => response('12345'), limits: small }))
      .rejects.toThrow(/^limit_exceeded/);
    await expect(fetchPublished(coffee, { fetchImpl: async () => response('1', { headers: { 'content-length': '99' } }), limits: small }))
      .rejects.toThrow(/^limit_exceeded/);
    await expect(fetchPublished(coffee, { fetchImpl: async () => { throw new TypeError('redirect mode is set to error'); } }))
      .rejects.toThrow(/^upstream_error/);
    const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    await expect(fetchPublished(coffee, { fetchImpl: async () => { throw timeout; } }))
      .rejects.toThrow(/^limit_exceeded/);
    await expect(fetchPublished({ ...coffee, site: { ...coffee.site, url: 'http://coffee.ravensberg.org' } }))
      .rejects.toThrow(/^upstream_error: Refusing non-HTTPS/);
  });

  it('maps failures while streaming the body, not only before headers', async () => {
    const failing = (err) => async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      body: (async function* chunks() {
        yield Buffer.from('{');
        throw err;
      })(),
    });
    await expect(fetchPublished(coffee, { fetchImpl: failing(new TypeError('terminated')) }))
      .rejects.toThrow(/^upstream_error: .*terminated/);
    const timeout = Object.assign(new Error('aborted'), { name: 'TimeoutError' });
    await expect(fetchPublished(coffee, { fetchImpl: failing(timeout) })).rejects.toThrow(/^limit_exceeded/);
  });
});

describe('loadItems', () => {
  it('reads <data-dir>/<product>.json offline', async () => {
    const { source, items } = await loadItems(tea, { dataDir: 'data' });
    expect(source.origin).toMatch(/tea\.json$/);
    expect(items.length).toBeGreaterThan(0);
    await expect(loadItems(tea, { dataDir: 'nope' })).rejects.toThrow(/^upstream_error/);
  });

  it('reports a file that fails to read after stat() as upstream_error', async () => {
    fsp.readFile.mockRejectedValueOnce(Object.assign(new Error('denied'), { code: 'EACCES' }));
    await expect(loadItems(tea, { dataDir: 'data' })).rejects.toThrow(/^upstream_error: Could not read .*EACCES/);
  });
});
