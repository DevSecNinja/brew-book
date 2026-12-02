import { describe, it, expect } from 'vitest';
import { coffee, tea, review, sampleItem } from './helpers.js';
import { MARKER, reviewLinks, commentBody, planComment } from '../scripts/lib/review-link.js';
import { notifyPublished } from '../scripts/notify-published.js';

const REPO = 'DevSecNinja/brew-book';
const BOT = 'github-actions[bot]';
const BUILD = 'abc123def456-20261202120000';
const issueUrl = (n) => `https://github.com/${REPO}/issues/${n}`;
const quiet = { log() {}, warn() {} };

function liveData(product, overrides = {}) {
  return {
    buildId: BUILD,
    product: product.id,
    source: 'github',
    items: [
      sampleItem({
        slug: 'roaster-bean',
        reviews: [review({ id: 5, url: issueUrl(5) }), review({ id: 9, url: issueUrl(9) })],
      }),
      sampleItem({ slug: 'other-bean', reviews: [review({ id: 7, url: issueUrl(7) })] }),
    ],
    ...overrides,
  };
}

const json = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});

/** A fake live site plus a fake GitHub issue-comments API that keeps state. */
function fakeWorld({ site = {}, comments = {} } = {}) {
  const state = { comments: structuredClone(comments), writes: [], nextId: 1000 };
  const fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    if (!url.startsWith('https://api.github.com/')) {
      const product = [coffee, tea].find((p) => url.startsWith(p.site.url));
      const served = site[product.id];
      if (served instanceof Error) throw served;
      return served === undefined ? json({}, 404) : json(served);
    }
    const path = url.replace(`https://api.github.com/repos/${REPO}`, '');
    let m = /^\/issues\/(\d+)\/comments\?per_page=(\d+)&page=(\d+)$/.exec(path);
    if (m && method === 'GET') {
      const [size, page] = [Number(m[2]), Number(m[3])];
      return json((state.comments[m[1]] ?? []).slice((page - 1) * size, page * size));
    }
    m = /^\/issues\/(\d+)\/comments$/.exec(path);
    if (m && method === 'POST') {
      const comment = { id: state.nextId++, user: { login: BOT }, body: JSON.parse(init.body).body };
      (state.comments[m[1]] ??= []).push(comment);
      state.writes.push(['create', Number(m[1])]);
      return json(comment, 201);
    }
    m = /^\/issues\/comments\/(\d+)$/.exec(path);
    if (m && method === 'PATCH') {
      const comment = Object.values(state.comments).flat().find((c) => c.id === Number(m[1]));
      comment.body = JSON.parse(init.body).body;
      state.writes.push(['update', comment.id]);
      return json(comment);
    }
    return json({ message: 'unexpected' }, 500);
  };
  return { state, fetch };
}

const run = (world, product = coffee) => notifyPublished({
  product, repo: REPO, token: 't', buildId: BUILD, fetch: world.fetch,
  sleep: async () => {}, attempts: 3, delayMs: 0, log: quiet,
});

describe('reviewLinks', () => {
  it('links every live review to its item page on the right site', () => {
    expect(reviewLinks(liveData(coffee), coffee, REPO)).toEqual([
      { issue: 5, url: 'https://coffee.ravensberg.org/bean/roaster-bean/' },
      { issue: 7, url: 'https://coffee.ravensberg.org/bean/other-bean/' },
      { issue: 9, url: 'https://coffee.ravensberg.org/bean/roaster-bean/' },
    ]);
    expect(reviewLinks(liveData(tea), tea, REPO)[0])
      .toEqual({ issue: 5, url: 'https://tea.ravensberg.org/tea/roaster-bean/' });
  });

  it('links nothing from sample data, another product or a missing file', () => {
    expect(reviewLinks(liveData(coffee, { source: 'sample' }), coffee, REPO)).toEqual([]);
    expect(reviewLinks(liveData(coffee, { source: 'sample-fallback' }), coffee, REPO)).toEqual([]);
    expect(reviewLinks(liveData(coffee, { source: undefined }), coffee, REPO)).toEqual([]);
    expect(reviewLinks(liveData(coffee), tea, REPO)).toEqual([]);
    expect(reviewLinks(null, coffee, REPO)).toEqual([]);
  });

  it('skips reviews that are not issues of this repository, and unsafe slugs', () => {
    const data = liveData(coffee, {
      items: [
        sampleItem({ reviews: [review({ id: 3, url: 'https://github.com/evil/repo/issues/3' })] }),
        sampleItem({ reviews: [review({ id: '4', url: issueUrl(4) })] }),
        sampleItem({ slug: '../x', reviews: [review({ id: 6, url: issueUrl(6) })] }),
      ],
    });
    expect(reviewLinks(data, coffee, REPO)).toEqual([]);
  });
});

describe('planComment', () => {
  const body = commentBody(coffee, 'https://coffee.ravensberg.org/bean/a/');

  it('names the site and the page, behind the marker', () => {
    expect(body.startsWith(MARKER)).toBe(true);
    expect(body).toContain('**Published review page** on Bean Book: https://coffee.ravensberg.org/bean/a/');
  });

  it('creates, keeps or updates the one bot comment', () => {
    expect(planComment([], body, BOT)).toEqual({ action: 'create' });
    expect(planComment([{ id: 1, user: { login: BOT }, body: body.replace(/\n/g, '\r\n') }], body, BOT))
      .toEqual({ action: 'none', id: 1 });
    const moved = commentBody(coffee, 'https://coffee.ravensberg.org/bean/b/');
    expect(planComment([{ id: 2, user: { login: BOT }, body: moved }], body, BOT))
      .toEqual({ action: 'update', id: 2 });
  });

  it('ignores the marker in comments by anyone else', () => {
    expect(planComment([{ id: 3, user: { login: 'mallory' }, body }], body, BOT))
      .toEqual({ action: 'create' });
  });
});

describe('notifyPublished', () => {
  it('comments once per live review, and a re-run changes nothing', async () => {
    const world = fakeWorld({ site: { coffee: liveData(coffee) } });
    const first = await run(world);
    expect(first.status).toBe('done');
    expect(world.state.writes).toEqual([['create', 5], ['create', 7], ['create', 9]]);
    expect(world.state.comments[7][0].body).toContain('https://coffee.ravensberg.org/bean/other-bean/');

    const again = await run(world);
    expect(again.results.map((r) => r.action)).toEqual(['none', 'none', 'none']);
    expect(world.state.writes).toHaveLength(3);
  });

  it('finds its comment on a late page of a long thread', async () => {
    const chatter = Array.from({ length: 2050 }, (_, i) => ({ id: i + 1, user: { login: 'someone' }, body: 'hi' }));
    const ours = { id: 9999, user: { login: BOT }, body: commentBody(coffee, 'https://coffee.ravensberg.org/bean/other-bean/') };
    const world = fakeWorld({ site: { coffee: liveData(coffee) }, comments: { 7: [...chatter, ours] } });
    const result = await run(world);
    expect(result.results.find((r) => r.issue === 7).action).toBe('none');
    expect(world.state.comments[7]).toHaveLength(2051);
  });

  it('edits the existing comment when the page moves', async () => {
    const old = commentBody(coffee, 'https://coffee.ravensberg.org/bean/old-slug/');
    const world = fakeWorld({
      site: { coffee: liveData(coffee) },
      comments: { 7: [{ id: 42, user: { login: BOT }, body: old }] },
    });
    await run(world);
    expect(world.state.writes).toContainEqual(['update', 42]);
    expect(world.state.comments[7]).toHaveLength(1);
    expect(world.state.comments[7][0].body).toContain('/bean/other-bean/');
  });

  it('posts nothing until the site serves this build', async () => {
    for (const served of [liveData(coffee, { buildId: 'older-build' }), undefined, new Error('offline')]) {
      const world = fakeWorld({ site: { coffee: served } });
      const result = await run(world);
      expect(result.status).toBe('not-live');
      expect(world.state.writes).toEqual([]);
    }
  });

  it('posts nothing when the live build fell back to sample data', async () => {
    const world = fakeWorld({ site: { coffee: liveData(coffee, { source: 'sample-fallback' }) } });
    expect((await run(world)).results).toEqual([]);
    expect(world.state.writes).toEqual([]);
  });

  it('waits for a deploy that is still propagating', async () => {
    let calls = 0;
    const world = fakeWorld();
    const fetch = async (url, init) => {
      if (url.startsWith(coffee.site.url)) {
        calls += 1;
        return json(calls < 3 ? liveData(coffee, { buildId: 'older-build' }) : liveData(coffee));
      }
      return world.fetch(url, init);
    };
    const result = await run({ fetch });
    expect(calls).toBe(3);
    expect(result.results).toHaveLength(3);
  });

  it('fails loudly when GitHub rejects a write', async () => {
    const world = fakeWorld({ site: { coffee: liveData(coffee) } });
    const fetch = async (url, init = {}) => (init.method === 'POST' ? json({ message: 'nope' }, 403) : world.fetch(url, init));
    await expect(run({ fetch })).rejects.toThrow(/403/);
  });
});
