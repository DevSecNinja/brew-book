/**
 * Build a pre-filled review issue link (specs/005-mcp-server). Nothing is
 * created: the owner opens the link and submits the form themselves.
 *
 * Values are keyed by product field id, cleaned by the build's own sanitizer,
 * and mapped to the issue form's field `id` and exact dropdown option text.
 */

import { sanitizeField, parseRating, fieldById, plainNumber, numericInput } from './sanitize.js';
import { DataError } from './mcp-data.js';

export const MAX_DRAFT_URL = 8000;

/** A bare number, possibly negative or with a decimal comma, e.g. "-4" or "12,5". */
const NUMERIC = /^\s*-?\d+(?:[.,]\d+)?\s*$/;

/** The form's "Other (not listed)" style placeholder option. */
const isOther = (option) => /^other\b/i.test(option);

/** The exact dropdown option for a sanitized value, or null. */
function dropdownOption(field, entry, value) {
  switch (field.type) {
    case 'rating':
      return entry.options.find((o) => parseRating(o) === value) ?? null;
    case 'currency':
      return entry.options.find((o) => o.split(/\s/)[0].toUpperCase() === value.code) ?? null;
    default:
      return entry.options.find((o) => o === value) ?? null;
  }
}

/**
 * @param {object} product - product config
 * @param {{title:string|null, fields:object[]}} form - parseIssueForm() output
 * @param {Record<string, string|number>} input - values keyed by field id
 */
export function buildReviewDraft(product, form, input) {
  const byLabel = new Map(form.fields.map((f) => [f.label, f]));
  const params = new Map();
  const ignored = [];
  const leftForForm = [];
  const raw = {};
  const review = {};
  const setBy = new Map();

  // Sanitize in product-config order, like sanitizeReview(): some fields read
  // earlier ones (e.g. origins split only when blend is "Blend").
  const order = (key) => {
    const i = product.fields.findIndex((f) => f.id === key);
    return i === -1 ? Infinity : i;
  };
  const entries = Object.entries(input ?? {}).sort(([a], [b]) => order(a) - order(b));

  for (const [key, value] of entries) {
    const field = fieldById(product, key);
    if (!field) {
      ignored.push({ field: key, reason: 'Not a review field of this product (see list_products).' });
      continue;
    }
    const entry = byLabel.get(field.label);
    if (!entry) {
      ignored.push({ field: key, reason: 'Not in the issue form.' });
      continue;
    }
    if (entry.type === 'checkboxes') {
      leftForForm.push(`${field.label} (checkboxes can't be pre-filled; tick them in the form)`);
      continue;
    }
    if (!['string', 'number'].includes(typeof value)) {
      ignored.push({ field: key, reason: 'Must be a string or number.' });
      continue;
    }

    let text = typeof value === 'number' ? plainNumber(value) : value;
    const numericField = field.type === 'rating' || field.type === 'number';
    if (numericField && (typeof value === 'number' || NUMERIC.test(value))) {
      text = numericInput(field, value);
      if (text == null) {
        ignored.push({ field: key, reason: `Out of range for "${field.label}".` });
        continue;
      }
    }
    raw[field.id] = String(text);
    // An invalid enum must not silently become its fallback ("Unknown").
    const clean = sanitizeField({ ...field, fallback: undefined }, raw, review);
    const invalidCurrency = field.type === 'currency'
      && clean?.code !== String(value).trim().slice(0, 3).toUpperCase();
    if (clean == null || clean === '' || (Array.isArray(clean) && clean.length === 0) || invalidCurrency) {
      ignored.push({ field: key, reason: `Not a valid ${field.type} value for "${field.label}".` });
      continue;
    }
    review[field.id] = clean;

    const ids = [];
    if (field.type === 'choiceOther') {
      // Only the exact placeholder option is rejected; "Other Brother Coffee" is a real name.
      const otherOption = entry.options.find(isOther);
      if (otherOption && clean.toLowerCase() === otherOption.toLowerCase()) {
        ignored.push({ field: key, reason: `Name the ${field.label.toLowerCase()} instead of "${clean}".` });
        delete review[field.id];
        continue;
      }
      const listed = entry.options.find((o) => o !== otherOption && o.toLowerCase() === clean.toLowerCase());
      const otherEntry = byLabel.get(field.otherLabel);
      if (listed) {
        review[field.id] = listed;
        params.set(entry.id, listed);
        ids.push(entry.id);
      } else if (otherEntry && otherOption) {
        params.set(entry.id, otherOption);
        params.set(otherEntry.id, clean);
        ids.push(entry.id, otherEntry.id);
      } else {
        ignored.push({ field: key, reason: 'The form has no place for an unlisted value.' });
        continue;
      }
    } else if (entry.type === 'dropdown') {
      const option = dropdownOption(field, entry, clean);
      if (option == null) {
        ignored.push({ field: key, reason: `No matching option for "${field.label}".` });
        delete review[field.id];
        continue;
      }
      params.set(entry.id, option);
      ids.push(entry.id);
    } else {
      params.set(entry.id, Array.isArray(clean) ? clean.join(', ') : typeof clean === 'number' ? plainNumber(clean) : String(clean));
      ids.push(entry.id);
    }
    setBy.set(field.id, ids);
  }

  // Apply the product's own clean-up (e.g. no grinder for pre-ground coffee).
  const warnings = product.extraWarnings ? product.extraWarnings(raw, review) : [];
  const processed = product.postProcess ? product.postProcess({ ...review }) : review;
  for (const [id, ids] of setBy) {
    if (review[id] != null && processed[id] == null) {
      for (const formId of ids) params.delete(formId);
      ignored.push({ field: id, reason: 'Dropped by the product rules (see warnings).' });
    }
  }

  for (const field of product.fields) {
    const required = field.required || byLabel.get(field.label)?.required;
    if (required && processed[field.id] == null) leftForForm.push(`${field.label} (required)`);
  }
  // Required form fields that aren't review data, e.g. the confirmation checkbox.
  const known = new Set(product.fields.flatMap((f) => [f.label, f.otherLabel]).filter(Boolean));
  for (const entry of form.fields) {
    if (entry.required && !known.has(entry.label)) leftForForm.push(`${entry.label} (required)`);
  }

  // "[Bean]: <Roaster> – <Bean name>": filled only when every placeholder is known.
  let title = null;
  if (form.title) {
    let complete = true;
    title = form.title.replace(/<([^>]+)>/g, (_, label) => {
      const field = product.fields.find((f) => f.label === label);
      const value = field ? processed[field.id] : null;
      if (value == null || typeof value === 'object') complete = false;
      return String(value ?? '');
    });
    if (!complete) title = null;
  }

  const url = new URL(`${product.site.repoUrl}/issues/new`);
  url.searchParams.set('template', product.issue.template);
  if (title) url.searchParams.set('title', title);
  for (const [id, value] of params) url.searchParams.set(id, value);
  if (url.href.length > MAX_DRAFT_URL) {
    throw new DataError('limit_exceeded', `The draft link would be longer than ${MAX_DRAFT_URL} characters; shorten the notes.`);
  }

  return {
    url: url.href,
    title,
    prefilled: Object.fromEntries(params),
    ignored,
    leftForForm,
    warnings,
    note: 'Nothing was submitted. Open the link, check the form, and submit it yourself.',
  };
}
