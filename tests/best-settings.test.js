import { describe, it, expect } from 'vitest';
import { pickBestSettings, buildFeed, headersFile } from '../scripts/lib/best-settings.js';
import { aggregate } from '../scripts/lib/aggregate.js';
import { sanitizeReview } from '../scripts/lib/sanitize.js';
import { parseIssue } from '../scripts/lib/parse-issue.js';
import { ratioToWater, guideRatio, bestSettingsRows } from '../src/text.js';
import { coffee, tea, review, issue, formBody } from './helpers.js';

describe('ratio parsing', () => {
  it('turns the sanitized a:b ratio into water per unit of coffee', () => {
    expect(ratioToWater('1:16')).toBe(16);
    expect(ratioToWater('1:16.67')).toBe(16.7);
    expect(ratioToWater('15:250')).toBe(16.7);
    expect(ratioToWater('2:1')).toBe(0.5);
    expect(ratioToWater(null)).toBeNull();
    expect(ratioToWater('16')).toBeNull();
    expect(ratioToWater('0:16')).toBeNull();
  });

  it('reads every free-text form the issue form allows', () => {
    const parse = (text) => {
      const raw = parseIssue(issue({ body: formBody({
        'Bean name': 'X', Roaster: 'Wakuli', Rating: '4.00 – Excellent', 'Brew ratio': text,
      }) }), coffee);
      return ratioToWater(sanitizeReview(raw, coffee).ratio);
    };
    expect(parse('1:16')).toBe(16);
    expect(parse('1 / 15,5')).toBe(15.5);
    expect(parse('16')).toBe(16);
    expect(parse('15:250')).toBe(16.7);
    expect(parse('strong')).toBeNull();
  });

  it('keeps only ratios inside the guide range', () => {
    const range = coffee.brewGuide.ratio;
    expect(guideRatio('1:14', range)).toBe(14);
    expect(guideRatio('1:18', range)).toBe(18);
    expect(guideRatio('1:13.9', range)).toBeNull();
    expect(guideRatio('1:2', range)).toBeNull();
    expect(guideRatio('1:16', undefined)).toBeNull();
  });
});

describe('pickBestSettings', () => {
  const pick = (reviews) => pickBestSettings(reviews, coffee);

  it('takes the whole recipe from the best-rated pour-over review', () => {
    const best = pick([
      review({ id: 1, rating: 3.5, ratio: '1:15', grindSetting: '90 clicks' }),
      review({ id: 2, rating: 4.25, ratio: '1:16', grindSetting: '100 clicks' }),
      review({ id: 3, rating: 5, brewMethod: 'Espresso', ratio: '1:2' }),
    ]);
    expect(best).toEqual({
      reviewId: 2,
      rating: 4.25,
      values: { ratio: '1:16', grinder: 'Kingrinder K6', grindSetting: '100 clicks', grindSize: 'Medium' },
    });
  });

  it('breaks rating ties by recorded settings, then recency, then issue number', () => {
    const sparse = review({ id: 5, rating: 4, ratio: null, submittedAt: '2026-03-01T00:00:00Z' });
    const full = review({ id: 4, rating: 4, ratio: '1:16', submittedAt: '2026-01-01T00:00:00Z' });
    expect(pick([sparse, full]).reviewId).toBe(4);
    expect(pick([full, sparse]).reviewId).toBe(4);

    const older = review({ id: 9, rating: 4, ratio: '1:15', submittedAt: '2026-01-01T00:00:00Z' });
    const newer = review({ id: 8, rating: 4, ratio: '1:17', submittedAt: '2026-02-01T00:00:00Z' });
    expect(pick([older, newer]).values.ratio).toBe('1:17');
    expect(pick([newer, older]).values.ratio).toBe('1:17');

    const a = review({ id: 10, rating: 4, ratio: '1:15' });
    const b = review({ id: 11, rating: 4, ratio: '1:17' });
    expect(pick([a, b]).reviewId).toBe(11);
    expect(pick([b, a]).reviewId).toBe(11);
  });

  it('never fills gaps from a lower-rated review', () => {
    const best = pick([
      review({ id: 1, rating: 4.5, ratio: null, grinder: null, grindSetting: null, grindSize: 'Fine' }),
      review({ id: 2, rating: 3, ratio: '1:16' }),
    ]);
    expect(best.values).toEqual({ grindSize: 'Fine' });
  });

  it('skips reviews that record no settings, counting Unknown as missing', () => {
    const empty = { ratio: null, grinder: null, grindSetting: null, grindSize: 'Unknown' };
    expect(pick([review({ rating: 5, ...empty })])).toBeNull();
    expect(pick([review({ rating: 5, ...empty }), review({ id: 2, rating: 2, ratio: '1:16' })]).reviewId).toBe(2);
  });

  it('uses a Pre-ground review for its ratio and grind size', () => {
    const raw = parseIssue(issue({ body: formBody({
      'Bean name': 'X', Roaster: 'Wakuli', Rating: '4.00 – Excellent',
      'How did you brew it?': 'V60 / Pour-over', 'Pre-ground or ground yourself?': 'Pre-ground',
      Grinder: 'K6', 'Grind setting': '100', 'Grind size': 'Medium-Fine', 'Brew ratio': '1:17',
    }) }), coffee);
    expect(pick([sanitizeReview(raw, coffee)]).values).toEqual({ ratio: '1:17', grindSize: 'Medium-Fine' });
  });

  it('returns null without pour-over reviews or config', () => {
    expect(pick([review({ brewMethod: 'Espresso' })])).toBeNull();
    expect(pick([])).toBeNull();
    expect(pickBestSettings([review()], tea)).toBeNull();
  });
});

describe('aggregate', () => {
  it('attaches best settings for coffee and leaves tea items unchanged', () => {
    const [bean] = aggregate([review({ ratio: '1:16' })], coffee);
    expect(bean.bestSettings.values.ratio).toBe('1:16');
    expect(bestSettingsRows(bean, coffee).map((r) => r.label)).toEqual(['Ratio', 'Grinder', 'Grind setting', 'Grind size']);

    const [leaf] = aggregate([review({ name: 'Sencha', maker: 'Ippodo Tea' })], tea);
    expect(leaf).not.toHaveProperty('bestSettings');
    expect(bestSettingsRows(leaf, tea)).toEqual([]);
  });
});

describe('brew-guide feed', () => {
  const items = aggregate([
    review({ id: 1, name: 'Guji', maker: 'Simon Lévelt', rating: 4, ratio: '1:16.67' }),
    review({ id: 2, name: 'Blend', maker: 'Wakuli', rating: 3, ratio: '1:20', grinder: null, grindSetting: null }),
    review({ id: 3, name: 'Shot', maker: 'Friedhats', rating: 5, brewMethod: 'Espresso', ratio: '1:2' }),
  ], coffee);
  const feed = buildFeed(items, coffee, '2026-12-12T00:00:00Z');

  it('lists only beans with best settings, in the shape the guide reads', () => {
    expect(feed).toEqual({
      version: 1,
      generatedAt: '2026-12-12T00:00:00Z',
      beans: [
        {
          slug: 'simon-levelt-guji',
          name: 'Guji',
          roaster: 'Simon Lévelt',
          rating: 4,
          ratio: 16.7,
          grinder: 'Kingrinder K6',
          grindSetting: '100 clicks',
          grindSize: 'Medium',
          url: 'https://coffee.ravensberg.org/bean/simon-levelt-guji/',
        },
        {
          slug: 'wakuli-blend',
          name: 'Blend',
          roaster: 'Wakuli',
          rating: 3,
          grindSize: 'Medium',
          url: 'https://coffee.ravensberg.org/bean/wakuli-blend/',
        },
      ],
    });
  });

  it('carries no reviewer identity or review text', () => {
    const text = JSON.stringify(feed);
    expect(text).not.toContain('octocat');
    expect(text).not.toContain('Lovely cup');
  });
});

describe('_headers', () => {
  /** Parse `_headers` into [{ path, headers: [line] }] blocks. */
  const rules = (text) => text.split('\n').reduce((out, line) => {
    if (!line.trim() || line.startsWith('#')) return out;
    if (/^\s/.test(line)) out.at(-1).headers.push(line.trim());
    else out.push({ path: line, headers: [] });
    return out;
  }, []);
  const origins = (text) => rules(text).flatMap((r) => r.headers)
    .filter((h) => /^access-control-allow-origin:/i.test(h))
    .map((h) => h.split(':').slice(1).join(':').trim());

  it('drops the default wildcard site-wide, then grants the feed to the guide only', () => {
    expect(rules(headersFile(coffee))).toEqual([
      { path: '/*', headers: ['! Access-Control-Allow-Origin'] },
      { path: '/api/v60-beans.json', headers: ['Access-Control-Allow-Origin: https://v60.ravensberg.org'] },
    ]);
  });

  it('gives tea the detach rule only', () => {
    expect(rules(headersFile(tea))).toEqual([{ path: '/*', headers: ['! Access-Control-Allow-Origin'] }]);
  });

  it.each([coffee, tea])('never sets a wildcard origin, though path selectors may use one ($id)', (product) => {
    const text = headersFile(product);
    expect(origins(text)).not.toContain('*');
    for (const origin of origins(text)) expect(origin).toMatch(/^https:\/\/[a-z0-9.-]+$/);
    expect(rules(text)[0].path).toBe('/*');
  });

  it('rejects unsafe feed config', () => {
    const withGuide = (brewGuide) => ({ ...coffee, brewGuide: { ...coffee.brewGuide, ...brewGuide } });
    expect(() => headersFile(withGuide({ feedPath: '/*' }))).toThrow(/feedPath/);
    expect(() => headersFile(withGuide({ feedPath: '/api/../x.json' }))).toThrow(/feedPath/);
    expect(() => headersFile(withGuide({ url: 'http://v60.ravensberg.org' }))).toThrow(/https/);
    expect(() => headersFile(withGuide({ url: '*' }))).toThrow();
  });
});
