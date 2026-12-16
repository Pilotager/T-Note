import { onMarkdownEnhance, parseNote } from '../../lib/markdown';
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
    decisions = [],
    slugs = new Set(),
    tasks = { total: 0, checked: 0 };
  let start = 0,
    fence = null;
  // Split at top-level headings only. Never split a list, a table or a quote.
  for (let i = 1; i <= lines.length; i++) {
    const marker = lines[i - 1].match(/^\s*([\x60]{3,}|~{3,})(.*)$/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = null;
    }
    if (i !== lines.length && fence) continue;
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
        decisions: result.decisions.map((d) => ({ ...d, line: d.line + start, end: d.end + start })),
      };
    }
    for (const h of part.outline) {
      if (h.slug && slugs.has(h.slug)) return parseNote(text);
      if (h.slug) slugs.add(h.slug);
      outline.push(h);
    }
    tasks.total += part.tasks.total;
    decisions.push(...part.decisions);
    tasks.checked += part.tasks.checked;
    parts.push(part);
    start = i;
  }
  last = parts;
  return { html: parts.map((p) => p.html), outline, tasks, decisions };
}
let current;
onMarkdownEnhance(() => {
  if (current) {
    last = [];
    self.onmessage({ data: current });
  }
});
self.onmessage = ({ data: { text, locale, id } }) => {
  current = { text, locale, id };
  try {
    self.postMessage({ id, result: render(text, locale) });
  } catch {
    self.postMessage({ id, error: true });
  }
};
