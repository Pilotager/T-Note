'use strict';
const { parseFenceMeta } = require('../../shared/fence-meta.cjs');
const { listDecisions } = require('../decisions.cjs');

const normalized = (s) => s.normalize('NFKC').toLowerCase();

// Scan code and prose separately. A Markdown example inside a code block must
// not become a task, heading or pending decision in the library.
function* entries(body, source) {
  const all = !source;
  if (all || source === 'd') {
    for (const d of listDecisions(body))
      if (d.selected === null) yield { source: 'd', label: d.question, line: d.line };
    if (!all) return;
  }
  let fence = '',
    lang = '',
    file = '';
  const lines = body.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i],
      line = i + 1;
    const marker = raw.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (!fence && marker) {
      fence = marker[1];
      const info = parseFenceMeta(marker[2]);
      lang = info.lang;
      file = info.meta.filename || info.meta.file || '';
      if (file && (all || source === 'f')) yield { source: 'f', label: file, line };
      continue;
    }
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
      else if ((all || source === 'c') && lang !== 'decision' && raw.trim())
        yield { source: 'c', label: raw.trim(), line, file };
      continue;
    }
    if (all || source === 's') {
      const h = raw.match(/^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
      if (h) yield { source: 's', label: h[1], line };
    }
    if (all || source === 'a') {
      const task = raw.match(/^\s*(?:[-+*]|\d+[.)])\s+\[([ xX])\]\s+(.+)$/);
      if (task) yield { source: 'a', label: (task[1] === ' ' ? '☐ ' : '☑ ') + task[2], line };
    }
    if (all || source === 'f') {
      for (const m of raw.matchAll(/`([^`\n]+\.[a-zA-Z0-9]{1,10})`/g))
        yield { source: 'f', label: m[1], line };
    }
  }
}

function discover(sql, hasFts, { source = '', query = '', projectBooks = [] }) {
  const needle = normalized(query.trim());
  if (!needle && !source) return [];
  const params = [];
  let filter = '';
  if (hasFts && [...needle].length >= 3) {
    filter = ' AND rowid IN (SELECT rowid FROM notes_fts WHERE notes_fts MATCH ?)';
    params.push('body : "' + needle.replaceAll('"', '""') + '"');
  } else if (hasFts && /^\p{Script=Han}{2}$/u.test(needle)) {
    filter = ' AND rowid IN (SELECT rowid FROM notes_pairs WHERE notes_pairs MATCH ?)';
    params.push(needle);
  }
  const result = [];
  const rows = sql(
    'SELECT id,bookId,title,body FROM notes WHERE trashed=0' +
      filter +
      ' ORDER BY bookId IN (SELECT value FROM json_each(?)) DESC, updatedAt DESC,rowid DESC',
  ).iterate(...params, JSON.stringify(projectBooks));
  for (const row of rows) {
    for (const e of entries(row.body, source)) {
      const hit = normalized(e.label).indexOf(needle);
      if (hit < 0) continue;
      const start = Math.max(0, hit - 45);
      const label = (start ? '…' : '') + e.label.slice(start, start + Math.max(200, needle.length + 70));
      result.push({
        source: e.source,
        key: e.source + '-' + row.id + '-' + e.line + '-' + result.length,
        noteId: row.id,
        label,
        detail: (e.file || row.title) + ' · L' + e.line,
        line: e.line,
        bookId: row.bookId,
      });
      if (result.length === 120) return result;
    }
  }
  return result;
}

function preview(note, line) {
  if (!note || note.trashed) return null;
  const lines = note.body.split(/\r?\n/);
  const start = Math.max(0, (line || 1) - 5);
  let fence = '';
  const excerpt = [];
  for (let i = 0; i < Math.min(lines.length, start + 32); i++) {
    const raw = lines[i];
    const marker = raw.match(/^\s*(`{3,}|~{3,})(.*)$/);
    let type = fence ? 'code' : 'text';
    let text = raw;
    if (marker && !fence) {
      fence = marker[1];
      const { lang, meta } = parseFenceMeta(marker[2]);
      type = 'fence';
      text = [lang, meta.filename || meta.file, meta.line && 'L' + meta.line].filter(Boolean).join(' · ');
    } else if (marker && marker[1].startsWith(fence) && !marker[2].trim()) {
      fence = '';
      type = 'end';
      text = '';
    } else if (!fence) {
      if (/^#{1,6}\s+/.test(raw)) type = 'heading';
      text = raw
        .replace(/^#{1,6}\s+/, '')
        .replace(/^\s*[-+*] \[([ xX])\] /, (_, m) => (m === ' ' ? '☐ ' : '☑ '))
        .replace(/!\[([^\]]*)\]\([^)]+\)/g, '▧ $1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    }
    if (i >= start) excerpt.push({ type, text: text.slice(0, 500) });
  }
  return {
    title: note.title,
    status: note.status,
    bookId: note.bookId,
    tasks: note.taskCount,
    checked: note.checkedTaskCount,
    start: start + 1,
    lines: excerpt,
  };
}

module.exports = { discover, preview, entries };
