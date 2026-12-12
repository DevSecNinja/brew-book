// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { footer } from '../src/app.js';
import { coffee, tea } from './helpers.js';

describe.each([
  ['coffee', coffee, tea],
  ['tea', tea, coffee],
])('%s footer', (_id, product, relatedProduct) => {
  it('links to the other review site', () => {
    const element = footer(null, 'dev', product);
    const link = [...element.querySelectorAll('a')]
      .find((candidate) => candidate.textContent === relatedProduct.site.name);

    expect(link?.href).toBe(`${relatedProduct.site.url}/`);
  });
});

describe('brew-guide footer link', () => {
  const visit = (product) => footer(null, 'dev', product).querySelectorAll('p')[1].textContent;

  it('names the guide after the sister site for coffee only', () => {
    expect(visit(coffee)).toBe('Also visit Leaf Book and V60 Brew Guide.');
    expect(visit(tea)).toBe('Also visit Bean Book.');
    const guide = [...footer(null, 'dev', coffee).querySelectorAll('a')]
      .find((a) => a.textContent === 'V60 Brew Guide');
    expect(guide.href).toBe('https://v60.ravensberg.org/');
  });
});
