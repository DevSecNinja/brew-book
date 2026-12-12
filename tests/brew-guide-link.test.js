import { describe, it, expect } from 'vitest';
import { brewGuideUrl, relatedLinks } from '../src/text.js';
import { coffee, tea, review, sampleItem } from './helpers.js';

const bean = (overrides = {}, ratio = '1:16') => sampleItem({
  name: 'Guji',
  maker: 'Simon Lévelt',
  bestSettings: ratio ? { reviewId: 1, rating: 4, values: { ratio } } : null,
  ...overrides,
});

describe('brewGuideUrl', () => {
  it('builds the guide deep link with the best ratio, bean and roaster', () => {
    expect(brewGuideUrl(bean(), coffee))
      .toBe('https://v60.ravensberg.org/?ratio=1%3A16&bean=Guji&roaster=Simon+L%C3%A9velt');
    const url = new URL(brewGuideUrl(bean({}, '1:16.7'), coffee));
    expect([...url.searchParams.keys()]).toEqual(['ratio', 'bean', 'roaster']);
    expect(url.searchParams.get('ratio')).toBe('1:16.7');
  });

  it('sends a ratio only within 1:14–1:18', () => {
    const ratioOf = (ratio) => new URL(brewGuideUrl(bean({}, ratio), coffee)).searchParams.get('ratio');
    expect(ratioOf('1:14')).toBe('1:14');
    expect(ratioOf('1:18')).toBe('1:18');
    expect(ratioOf('1:13.9')).toBeNull();
    expect(ratioOf('1:20')).toBeNull();
    expect(ratioOf(null)).toBeNull();
  });

  it('still links pour-over beans without settings, but not other beans', () => {
    const url = new URL(brewGuideUrl(bean({}, null), coffee));
    expect(url.search).toBe('?bean=Guji&roaster=Simon+L%C3%A9velt');
    const espresso = bean({ reviews: [review({ brewMethod: 'Espresso' })] });
    expect(brewGuideUrl(espresso, coffee)).toBeNull();
  });

  it('sends the roaster only together with the bean name', () => {
    const url = new URL(brewGuideUrl(bean({ name: '' }), coffee));
    expect(url.search).toBe('?ratio=1%3A16');
  });

  it('keeps hostile or long names inside encoded query values', () => {
    const url = new URL(brewGuideUrl(bean({ name: '../x?ratio=1:2&a=b#frag', maker: 'é'.repeat(100) }), coffee));
    expect(url.origin + url.pathname).toBe('https://v60.ravensberg.org/');
    expect(url.hash).toBe('');
    expect(url.searchParams.get('ratio')).toBe('1:16');
    expect(url.searchParams.get('bean')).toBe('../x?ratio=1:2&a=b#frag');
    expect(url.searchParams.get('roaster')).toBe('é'.repeat(80));
  });

  it('is off for products without a brew guide', () => {
    expect(brewGuideUrl(bean(), tea)).toBeNull();
    expect(relatedLinks(tea)).toEqual([tea.site.relatedSite]);
    expect(relatedLinks(coffee).map((l) => l.name)).toEqual(['Leaf Book', 'V60 Brew Guide']);
  });
});
