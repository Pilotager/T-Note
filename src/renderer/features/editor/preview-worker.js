import { parseNote } from '../../lib/markdown';
import { setWorkerLocale } from '../../lib/locale';
let last = [],
  language = '';
function render(text, locale) {
  if (language !== locale) {
    language = locale;
    setWorkerLocale(locale);
    last = [];
  }
  const lines = text.split('\n'),
    parts = [],
    outline = [],
    slugs = new Set(),
    tasks = { total: 0, checked: 0 };
  let start = 0;
  // Split at top-level headings only. Never split a list, a table or a quote.
  for (let i = 1; i <= lines.length; i++) {
    if (i !== lines.length && (i - start < 80 || !/^#{1,6}\s/.test(lines[i]) || lines[i - 1].trim()))
      continue;
    const source = lines.slice(start, i).join('\n');
    const old = last[parts.length];
    let part = old;
    if (!old || old.source !== source || old.start !== start) {
      const result = parseNote(source);
      const html = result.html.replace(
        / (data-(?:source-line(?:-end)?|task-line))="(\d+)"/g,
        (_, key, n) => ' ' + key + '="' + (Number(n) + start) + '"',
      );
      part = {
        start,
        source,
        html,
        outline: result.outline.map((h) => ({ ...h, line: h.line + start })),
        tasks: result.tasks,
      };
    }
    for (const h of part.outline) {
      if (h.slug && slugs.has(h.slug)) return parseNote(text);
      if (h.slug) slugs.add(h.slug);
      outline.push(h);
    }
    tasks.total += part.tasks.total;
    tasks.checked += part.tasks.checked;
    parts.push(part);
    start = i;
  }
  last = parts;
  return { html: parts.map((p) => p.html), outline, tasks };
}
self.onmessage = ({ data: { text, locale, id } }) => {
  try {
    self.postMessage({ id, result: render(text, locale) });
  } catch {
    self.postMessage({ id, error: true });
  }
};
