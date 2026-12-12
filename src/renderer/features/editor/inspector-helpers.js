import { countMarkdownTasks } from '../../lib/markdown-helpers.js';

const WORD_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[A-Za-z0-9_]+(?:['’-][A-Za-z0-9_]+)*/gu;
const NOTE_LINK_RE = /t-note:\/\/note\/([A-Za-z0-9_-]+)/g;

export function computeDocumentStats(body = '') {
  const text = String(body || '');
  const words = (text.match(WORD_RE) || []).length;
  const chars = text.replace(/\s/g, '').length;
  const lines = text ? text.split(/\r?\n/).length : 0;
  const readMinutes = words > 0 ? Math.max(1, Math.ceil(words / 240)) : 0;
  const tasks = countMarkdownTasks(text);
  return { words, chars, lines, readMinutes, tasks };
}

export function extractOutgoingNoteIds(body = '', selfId = '') {
  const text = String(body || '');
  const seen = new Set();
  const ids = [];
  for (const match of text.matchAll(NOTE_LINK_RE)) {
    const id = match[1];
    if (!id || id === selfId || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

export function extractBacklinkContext(body = '', targetId = '') {
  if (!body || !targetId) return '';
  const needle = 't-note://note/' + targetId;
  const lines = String(body).split(/\r?\n/);
  for (const raw of lines) {
    if (!raw.includes(needle)) continue;
    const cleaned = raw
      .replace(/\[([^\]]+)\]\(t-note:\/\/note\/[^)]+\)/g, '$1')
      .replace(/t-note:\/\/note\/[^\s)]+/g, '')
      .replace(/^\s*(?:[-+*]|\d+[.)]|#{1,6}|>)\s+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned) return cleaned.length > 96 ? cleaned.slice(0, 95) + '…' : cleaned;
  }
  return '';
}

export function activeHeadingLine(headings = [], cursorLine = 1) {
  let active = null;
  for (const h of headings) {
    if (h.line <= cursorLine) active = h.line;
    else break;
  }
  return active ?? headings[0]?.line ?? null;
}

// Traverse headings, task markers and bare links together so the inspector
// does not split the document once for each of its sections.
export function inspectMarkdown(text = '', selfId = '') {
  const headings = [],
    ids = new Set(),
    tasks = { total: 0, checked: 0 };
  const lines = text ? text.split(/\r?\n/) : [];
  let fence = null,
    words = 0,
    chars = 0;
  for (const [index, line] of lines.entries()) {
    words += line.match(WORD_RE)?.length || 0;
    chars += line.replace(/\s/g, '').length;
    const marker = line.match(/^\s*([\x60]{3,}|~{3,})(.*)$/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;
    const heading = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) headings.push({ level: heading[1].length, label: heading[2], line: index + 1 });
    const task = line.match(/^\s*(?:[-+*]|\d+[.)])\s+\[([ xX])\]\s+/);
    if (task) {
      tasks.total++;
      if (task[1] !== ' ') tasks.checked++;
    }
    if (line.includes('t-note://'))
      for (const m of line.matchAll(NOTE_LINK_RE)) if (m[1] !== selfId) ids.add(m[1]);
  }
  return {
    stats: { words, chars, lines: lines.length, tasks, readMinutes: Math.ceil(words / 240) },
    headings,
    ids: [...ids],
  };
}
