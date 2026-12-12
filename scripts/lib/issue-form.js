/**
 * Read the parts of a GitHub issue form the review draft needs: each field's
 * `id`, `type`, `label`, dropdown `options` and `validations.required`, plus
 * the title template.
 *
 * This is not a general YAML parser. It reads the committed forms in
 * `.github/ISSUE_TEMPLATE/`, which tests/products.test.js and
 * tests/review-draft.test.js check against every product config.
 */

const unquote = (s) => {
  const t = s.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
  return t;
};

/**
 * @param {string} yaml
 * @returns {{title:string|null, fields:{id:string, type:string, label:string, options:string[]}[]}}
 */
export function parseIssueForm(yaml) {
  const lines = String(yaml ?? '').replace(/\r\n?/g, '\n').split('\n');
  const titleLine = lines.find((l) => /^title:\s/.test(l));
  const fields = [];
  let current = null;
  let inOptions = false;

  for (const line of lines) {
    const type = /^ {2}- type:\s*(\S+)\s*$/.exec(line);
    if (type) {
      current = { id: null, type: type[1], label: null, options: [], required: false };
      fields.push(current);
      inOptions = false;
      continue;
    }
    if (!current) continue;
    if (/^ {6,}required:\s*true\s*$/.test(line)) {
      current.required = true;
      continue;
    }
    const id = /^ {4}id:\s*(\S+)\s*$/.exec(line);
    if (id) {
      current.id = id[1];
      continue;
    }
    const label = /^ {6}label:\s*(.+)$/.exec(line);
    if (label) {
      current.label = unquote(label[1]);
      continue;
    }
    if (/^ {6}options:\s*$/.test(line)) {
      inOptions = current.type === 'dropdown';
      continue;
    }
    const option = /^ {8}- (.+)$/.exec(line);
    if (inOptions && option) {
      current.options.push(unquote(option[1]));
      continue;
    }
    if (/^ {0,6}\S/.test(line)) inOptions = false;
  }

  return {
    title: titleLine ? unquote(titleLine.replace(/^title:\s*/, '')) : null,
    fields: fields.filter((f) => f.id && f.label),
  };
}
