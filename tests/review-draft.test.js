import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseIssueForm } from '../scripts/lib/issue-form.js';
import { buildReviewDraft, MAX_DRAFT_URL } from '../scripts/lib/review-draft.js';
import { coffee, tea } from './helpers.js';

const formOf = (product) => parseIssueForm(readFileSync(`.github/ISSUE_TEMPLATE/${product.issue.template}`, 'utf8'));

describe.each([coffee, tea])('$id issue form', (product) => {
  const form = formOf(product);

  it('gives every product field a form id and matching dropdown options', () => {
    const byLabel = new Map(form.fields.map((f) => [f.label, f]));
    for (const field of product.fields) {
      expect(byLabel.get(field.label)?.id, field.label).toMatch(/^[a-z_]+$/);
      if (field.otherLabel) expect(byLabel.get(field.otherLabel)?.id).toBeTruthy();
      if (field.type === 'enum') expect(byLabel.get(field.label).options).toEqual(field.options);
    }
    expect(form.title).toMatch(/<.+> – <.+>/);
  });
});

describe('buildReviewDraft', () => {
  const draft = (fields, product = coffee) => buildReviewDraft(product, formOf(product), fields);
  const params = (d) => Object.fromEntries(new URL(d.url).searchParams);

  it('pre-fills form ids with exact option text and the title', () => {
    const d = draft({
      name: 'Parade', maker: 'wakuli', rating: 4, brewMethod: 'v60 / pour-over', ratio: '1/16', currency: 'usd', cost: '12,50',
    });
    expect(d.url.startsWith('https://github.com/DevSecNinja/brew-book/issues/new?template=bean-review.yml&title=')).toBe(true);
    expect(params(d)).toEqual({
      template: 'bean-review.yml',
      title: '[Bean]: Wakuli – Parade',
      name: 'Parade',
      roaster: 'Wakuli',
      rating: '4.00 – Excellent',
      brew_method: 'V60 / Pour-over',
      brew_ratio: '1:16',
      currency: 'USD ($)',
      cost: '12.5',
    });
    expect(d.ignored).toEqual([]);
    expect(d.leftForForm).toEqual([
      'Roast type (required)', 'Roast level (required)', 'Single origin or blend? (required)', 'Confirmation (required)',
    ]);
  });

  it('routes an unlisted maker through "Other (not listed)"', () => {
    expect(params(draft({ maker: 'My <b>Local</b> Roastery' }))).toMatchObject({
      roaster: 'Other (not listed)', roaster_other: 'My Local Roastery',
    });
    expect(draft({ maker: 'Other (not listed)' }).ignored[0].field).toBe('maker');
    expect(params(draft({ maker: 'Other Brother Coffee' }))).toMatchObject({
      roaster: 'Other (not listed)', roaster_other: 'Other Brother Coffee',
    });
  });

  it('reports what it could not pre-fill, and why', () => {
    const d = draft({ roastType: 'Turbo', rating: 4.1, currency: 'XYZ', nope: 'x', decaf: 'yes', name: 'Guji' });
    expect(d.ignored.map((i) => i.field).sort()).toEqual(['currency', 'nope', 'rating', 'roastType']);
    expect(d.leftForForm[0]).toMatch(/^Decaffeinated \(checkboxes/);
    expect(params(d)).toEqual({ template: 'bean-review.yml', name: 'Guji' });
    expect(d.title).toBeNull();
  });

  it('checks typed numbers against the field and never writes exponents', () => {
    const d = draft({ rating: -4, cost: 0.0000005, weightGrams: '250' });
    expect(d.ignored.map((i) => i.field)).toEqual(['rating']);
    expect(params(d)).toMatchObject({ cost: '0.0000005', weight: '250' });
    expect(params(draft({ cost: '0.0000001' })).cost).toBe('0.0000001');
    expect(params(draft({ rating: 4, cost: 12.5 }))).toMatchObject({ rating: '4.00 – Excellent', cost: '12.5' });
    expect(draft({ rating: '-4' }).ignored[0].field).toBe('rating');
  });

  it('sanitizes in config order, whatever the key order', () => {
    const origins = `${'A'.repeat(150)}, ${'B'.repeat(150)}`;
    const first = params(draft({ origins, blend: 'Blend' }));
    const last = params(draft({ blend: 'Blend', origins }));
    expect(first.origin).toBe(origins);
    expect(last.origin).toBe(origins);
  });

  it('applies the product rules, e.g. no grinder for pre-ground coffee', () => {
    const d = draft({ grindSource: 'Pre-ground', grinder: 'K6', grindSetting: '100 clicks' });
    expect(params(d)).toEqual({ template: 'bean-review.yml', grind_source: 'Pre-ground' });
    expect(d.warnings[0]).toMatch(/Pre-ground/);
  });

  it('works for tea and rejects links that are too long', () => {
    const d = draft({ name: 'Sencha', maker: 'Ippodo Tea', teaType: 'Green', waterTemp: 80 }, tea);
    expect(params(d)).toMatchObject({ title: '[Tea]: Ippodo Tea – Sencha', tea_type: 'Green' });
    expect(() => draft({ notes: 'é'.repeat(2000) })).toThrow(/^limit_exceeded/);
    expect(MAX_DRAFT_URL).toBe(8000);
  });
});
