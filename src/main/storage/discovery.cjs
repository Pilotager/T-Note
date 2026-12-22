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

const stop = new Set([
  'and',
  'the',
  'that',
  'from',
  'this',
  'function',
  'const',
  'return',
  'import',
  'export',
  'https',
  'note',
  'true',
  'false',
  'with',
  '方案',
  '相关',
  '问题',
  '实现',
  '我们',
  '进行',
  '可以',
  '需要',
  '当前',
  '使用',
]);
function terms(text) {
  const set = new Set();
  for (const [word] of normalized(text).matchAll(/\p{Script=Han}+|[\p{L}\p{N}_-]{3,}/gu)) {
    if (/^\p{Script=Han}/u.test(word)) {
      for (let i = 0; i + 1 < word.length; i++) set.add(word.slice(i, i + 2));
    } else if (word.length < 50) set.add(word);
  }
  for (const w of stop) set.delete(w);
  return set;
}

function features(row) {
  const files = new Set();
  for (const entry of entries(row.body, 'f')) files.add(entry.label.replace(/^\.\//, ''));
  const title = terms(row.title);
  const words = terms(row.body.slice(0, 6000).replace(/\]\([^)]+\)/g, ']'));
  const vector = new Map();
  for (const word of title) vector.set(word, 3);
  for (const word of words) {
    if (vector.size >= 180) break;
    if (!vector.has(word)) vector.set(word, 1);
  }
  return { version: row.version, files, vector };
}

// Versioned features stay in the search worker. Only a small ranked result and
// the evidence for it travel to the renderer, never a copy of the library.
function createSuggestions(sql) {
  const cache = new Map();
  return ({ id, projectBooks = [] }) => {
    const rows = sql(
      'SELECT id, title, bookId, version FROM notes WHERE trashed=0 ORDER BY updatedAt DESC',
    ).all();
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const key of cache.keys()) if (!byId.has(key)) cache.delete(key);
    const here = byId.get(id);
    if (!here) return [];
    const freq = new Map();
    for (const row of rows) {
      if (cache.get(row.id)?.version !== row.version) {
        const data = sql('SELECT body FROM notes WHERE id=?').get(row.id);
        if (!data) continue;
        cache.set(row.id, features({ ...row, body: data.body }));
      }
      row.features = cache.get(row.id);
      for (const key of row.features.vector.keys()) freq.set(key, 1 + (freq.get(key) || 0));
    }
    if (!here.features) return [];
    const linked = new Map(
      sql(`SELECT CASE WHEN sourceId=? THEN targetId ELSE sourceId END AS id,
      CASE WHEN sourceId=? THEN 'outgoing' ELSE 'incoming' END AS direction
      FROM note_links WHERE sourceId=? OR targetId=?`)
        .all(id, id, id, id)
        .map((x) => [x.id, x.direction]),
    );
    const tagged = new Map(
      sql(`SELECT nt.noteId,t.name FROM note_tags nt JOIN tags t ON nt.tagId=t.id
      WHERE nt.tagId IN (SELECT tagId FROM note_tags WHERE noteId=?) ORDER BY t.name`)
        .all(id)
        .map((x) => [x.noteId, x.name]),
    );
    const project = new Set(projectBooks);
    const idf = new Map([...freq].map(([key, n]) => [key, 1 + Math.log((1 + rows.length) / (1 + n))]));
    function norm(v) {
      let n = 0;
      for (const [word, weight] of v) n += (weight * idf.get(word)) ** 2;
      return Math.sqrt(n) || 1;
    }
    const origin = here.features.vector,
      magnitude = norm(origin);
    const ranked = [];
    for (const row of rows) {
      if (row.id === id || !row.features) continue;
      const reasons = [];
      let score = 0;
      const file = [...row.features.files].find((f) => here.features.files.has(f));
      if (file) {
        score += 9;
        reasons.push(['file', file]);
      }
      if (linked.has(row.id)) {
        score += 7;
        reasons.push([linked.get(row.id)]);
      }
      if (tagged.has(row.id)) {
        score += 4;
        reasons.push(['tag', tagged.get(row.id)]);
      }
      let dot = 0,
        best = 0,
        term = '';
      for (const [word, w] of row.features.vector) {
        if (!origin.has(word)) continue;
        const match = w * origin.get(word) * idf.get(word) ** 2;
        dot += match;
        if (match > best) {
          best = match;
          term = word;
        }
      }
      const similarity = dot / (magnitude * norm(row.features.vector));
      if (similarity >= 0.1) {
        score += 8 * similarity;
        reasons.push(['topic', term]);
      }
      if (!score) continue;
      if (project.has(row.bookId) || here.bookId === row.bookId) {
        score += 2;
        reasons.push(['project']);
      }
      ranked.push({ id: row.id, title: row.title, score, reasons });
    }
    return ranked.sort((a, b) => b.score - a.score).slice(0, 6);
  };
}
module.exports = { discover, createSuggestions, preview, entries };
