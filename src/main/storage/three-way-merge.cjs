'use strict';

let diffLib;
const getDiffLines = () => (diffLib ??= require('diff')).diffLines;

function splitLines(text) {
  const s = String(text ?? '');
  if (!s) return [];
  return s.split('\n');
}

function computeHunks(baseText, targetText) {
  const baseLines = splitLines(baseText);
  const parts = getDiffLines()(
    baseLines.length ? baseLines.join('\n') + '\n' : '',
    targetText ? String(targetText) + '\n' : '',
  );
  const hunks = [];
  let basePos = 0;
  let i = 0;
  while (i < parts.length) {
    const part = parts[i];
    const lines = part.value.endsWith('\n') ? part.value.slice(0, -1).split('\n') : part.value.split('\n');
    if (!part.added && !part.removed) {
      basePos += lines.length;
      i++;
      continue;
    }
    const start = basePos;
    let removedCount = 0;
    const inserted = [];
    while (i < parts.length && (parts[i].added || parts[i].removed)) {
      const p = parts[i];
      const pLines = p.value.endsWith('\n') ? p.value.slice(0, -1).split('\n') : p.value.split('\n');
      if (p.removed) {
        removedCount += pLines.length;
        basePos += pLines.length;
      } else if (p.added) {
        inserted.push(...pLines);
      }
      i++;
    }
    hunks.push({ start, end: start + removedCount, lines: inserted });
  }
  return hunks;
}

function sameLines(a, b) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function mergeBodyLines(baseText, mineText, theirsText) {
  if (mineText === theirsText) return { conflict: false, body: mineText };
  if (mineText === baseText) return { conflict: false, body: theirsText };
  if (theirsText === baseText) return { conflict: false, body: mineText };

  const baseLines = splitLines(baseText);
  const mineHunks = computeHunks(baseText, mineText).map((h) => ({ ...h, side: 'mine' }));
  const theirHunks = computeHunks(baseText, theirsText).map((h) => ({ ...h, side: 'theirs' }));

  const combined = [...mineHunks, ...theirHunks].sort(
    (a, b) => a.start - b.start || a.end - b.end,
  );

  const mergedHunks = [];
  for (const h of combined) {
    const prev = mergedHunks.at(-1);
    if (!prev) {
      mergedHunks.push(h);
      continue;
    }
    const identical = prev.start === h.start && prev.end === h.end && sameLines(prev.lines, h.lines);
    if (identical) continue;
    // Overlapping ranges (including two different insertions at the exact same point) conflict.
    const overlaps =
      h.start < prev.end ||
      (prev.start === prev.end && h.start === prev.start) ||
      (h.start === h.end && h.start <= prev.end && prev.start < prev.end);
    if (overlaps) return { conflict: true, body: null };
    mergedHunks.push(h);
  }

  const out = [];
  let cursor = 0;
  for (const h of mergedHunks) {
    if (h.start > cursor) out.push(...baseLines.slice(cursor, h.start));
    out.push(...h.lines);
    cursor = h.end;
  }
  if (cursor < baseLines.length) out.push(...baseLines.slice(cursor));
  return { conflict: false, body: out.join('\n') };
}

function mergeNoteThreeWay({ base, mine, theirs }) {
  if (!base || !mine || !theirs) return { resolved: false };
  const merged = { ...theirs };
  for (const field of ['title', 'bookId', 'status', 'pinned', 'trashed']) {
    if (mine[field] === theirs[field] || mine[field] === base[field]) continue;
    if (theirs[field] === base[field]) merged[field] = mine[field];
    else return { resolved: false, reason: 'field:' + field };
  }
  const bodyResult = mergeBodyLines(base.body, mine.body, theirs.body);
  if (bodyResult.conflict) return { resolved: false, reason: 'body' };
  merged.body = bodyResult.body;

  const baseTags = new Set(base.tagIds || []);
  const mineTags = new Set(mine.tagIds || []);
  const theirTags = new Set(theirs.tagIds || []);
  merged.tagIds = [...new Set([...mineTags, ...theirTags])].filter(
    (t) => !baseTags.has(t) || (mineTags.has(t) && theirTags.has(t)),
  );
  return { resolved: true, note: merged };
}

module.exports = { mergeBodyLines, mergeNoteThreeWay };
