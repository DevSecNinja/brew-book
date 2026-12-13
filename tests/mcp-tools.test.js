import { describe, it, expect } from 'vitest';
import { aggregate } from '../scripts/lib/aggregate.js';
import { listProducts, searchItems, getItem, getBestSettings, getStats } from '../scripts/lib/mcp-tools.js';
import { readForms } from '../scripts/mcp-server.js';
import { coffee, tea, review } from './helpers.js';

const beans = aggregate([
  review({ id: 1, name: 'Guji', maker: 'Simon Lévelt', rating: 4.5, origins: ['Ethiopia'], flavours: ['Citrus'], ratio: '1:16', submittedAt: '2026-03-01T00:00:00Z' }),
  review({ id: 2, name: 'Guji', maker: 'Simon Lévelt', rating: 3.5, origins: ['Ethiopia'], submittedAt: '2026-01-01T00:00:00Z' }),
  review({ id: 3, name: 'Parade', maker: 'Wakuli', rating: 3, origins: ['Brazil'], flavours: ['Nutty'], cost: 8, weightGrams: 250, brewMethod: 'Espresso', submittedAt: '2026-02-01T00:00:00Z' }),
], coffee);

describe('searchItems', () => {
  const slugs = (args) => searchItems(beans, coffee, args).items.map((i) => i.slug);

  it('matches text over name, maker, facts and flavours, best first', () => {
    expect(slugs({})).toEqual(['simon-levelt-guji', 'wakuli-parade']);
    expect(slugs({ query: 'levelt' })).toEqual(['simon-levelt-guji']);
    expect(slugs({ query: 'BRAZIL' })).toEqual(['wakuli-parade']);
    expect(slugs({ query: 'nutty' })).toEqual(['wakuli-parade']);
    expect(slugs({ query: 'nothing like this' })).toEqual([]);
  });

  it('applies exact filters and the limit', () => {
    expect(slugs({ maker: 'simon levelt' })).toEqual(['simon-levelt-guji']);
    expect(slugs({ origin: 'ethiopia' })).toEqual(['simon-levelt-guji']);
    expect(slugs({ origin: 'Ethio' })).toEqual([]);
    expect(slugs({ flavour: 'Citrus' })).toEqual(['simon-levelt-guji']);
    expect(slugs({ minRating: 3.5 })).toEqual(['simon-levelt-guji']);
    const page = searchItems(beans, coffee, { limit: 1 });
    expect(page.total).toBe(2);
    expect(page.items[0].url).toBe('https://coffee.ravensberg.org/bean/simon-levelt-guji/');
  });
});

describe('getItem', () => {
  it('returns facts, best settings and reviews without avatars', () => {
    const item = getItem(beans, coffee, 'simon-levelt-guji');
    expect(item.averageRating).toBe(4);
    expect(item.facts.origins).toEqual(['Ethiopia']);
    expect(item.bestSettings.settings[0]).toEqual({ label: 'Ratio', value: '1:16' });
    expect(item.bestSettings.brewGuideUrl).toContain('ratio=1%3A16');
    expect(item.reviews[0]).toMatchObject({ id: 1, author: 'octocat', rating: 4.5, ratio: '1:16', currency: 'EUR' });
    expect(JSON.stringify(item)).not.toContain('avatars.githubusercontent.com');
    expect(item.reviews[0]).not.toHaveProperty('origins');
  });

  it('reports unknown or malformed slugs', () => {
    expect(() => getItem(beans, coffee, 'nope')).toThrow(/^not_found/);
    expect(() => getItem(beans, coffee, '../x')).toThrow(/^invalid_input/);
  });

  it('finds the longest slugs the build can produce', () => {
    const long = aggregate([review({ name: 'n'.repeat(200), maker: 'm'.repeat(200) })], coffee);
    const { items } = searchItems(long, coffee, {});
    expect(items[0].slug.length).toBe(401);
    expect(getItem(long, coffee, items[0].slug).name).toHaveLength(200);
  });
});

describe('getBestSettings', () => {
  it('lists coffee recipes and describes one bean', () => {
    const all = getBestSettings(beans, coffee);
    expect(all.items.map((i) => i.slug)).toEqual(['simon-levelt-guji']);
    expect(getBestSettings(beans, coffee, 'wakuli-parade').settings).toEqual([]);
    expect(getBestSettings(beans, coffee, 'simon-levelt-guji').fromReviewRating).toBe(4.5);
  });

  it('is not supported for tea', () => {
    expect(() => getBestSettings([], tea)).toThrow(/^not_supported/);
  });

  it('validates an explicitly empty slug instead of listing everything', () => {
    expect(() => getBestSettings(beans, coffee, '')).toThrow(/^invalid_input/);
  });
});

describe('getStats', () => {
  it('counts, ranks, lists the newest reviews and the best value', () => {
    const stats = getStats(beans, coffee, { limit: 2 });
    expect(stats).toMatchObject({ itemCount: 2, reviewCount: 3 });
    expect(stats.topRated.map((i) => i.slug)).toEqual(['simon-levelt-guji', 'wakuli-parade']);
    expect(stats.recentReviews.map((r) => r.submittedAt.slice(0, 7))).toEqual(['2026-03', '2026-02']);
    expect(stats.bestValue[0]).toMatchObject({ slug: 'wakuli-parade', valuePer100g: 3.2, currency: 'EUR', text: '€3.20 / 100g' });
  });
});

describe('listProducts', () => {
  it('describes both products from their configs', () => {
    const [c, t] = listProducts([coffee, tea], readForms([coffee, tea]));
    expect(c).toMatchObject({ id: 'coffee', name: 'Bean Book', bestSettings: true, terms: { maker: 'roaster' } });
    expect(t).toMatchObject({ id: 'tea', name: 'Leaf Book', bestSettings: false, brewGuide: null });
    expect(c.reviewFields.find((f) => f.id === 'decaf').prefill).toBe(false);
    expect(c.reviewFields.find((f) => f.id === 'ratio').prefill).toBe(true);
    // Required by the issue form even though the config doesn't require them.
    expect(c.reviewFields.find((f) => f.id === 'roastType').required).toBe(true);
    expect(c.reviewFields.find((f) => f.id === 'ratio').required).toBe(false);
  });
});
