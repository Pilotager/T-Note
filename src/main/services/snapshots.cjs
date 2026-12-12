'use strict';
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { atomicFile } = require('./sync.cjs');
const hash = (x) => crypto.createHash('sha256').update(x).digest('hex');
const fields = ['notes', 'revisions', 'attachments'];
function archiveSnapshot(target, snapshot) {
  const root = path.join(path.dirname(target), 'T-Note-history');
  const objects = path.join(root, 'objects');
  fs.mkdirSync(objects, { recursive: true, mode: 0o700 });
  const manifest = { ...snapshot, format: 't-note-incremental', savedAt: Date.now() };
  function store(item) {
    const text = JSON.stringify(item),
      id = hash(text),
      file = path.join(objects, id);
    if (!fs.existsSync(file)) atomicFile(file, text);
    return id;
  }
  for (const field of fields) {
    // Batch small records so a first backup doesn't need a write per note.
    const size = field === 'attachments' ? 1 : 64;
    const records = snapshot[field].slice().sort((a, b) => a.id.localeCompare(b.id));
    manifest[field] = [];
    for (let i = 0; i < records.length; i += size) manifest[field].push(store(records.slice(i, i + size)));
  }
  const key = new Date().toISOString().slice(0, 13);
  atomicFile(path.join(root, key + '.json'), manifest);
  const manifests = fs
    .readdirSync(root)
    .filter((s) => /^\d{4}-\d\d-\d\dT\d\d\.json$/.test(s))
    .sort()
    .reverse();
  if (manifests.length <= 48) return;
  const keep = new Set(manifests.slice(0, 24));
  const days = new Set();
  for (const file of manifests) {
    const day = file.slice(0, 10);
    if (!days.has(day) && days.size < 24) {
      keep.add(file);
      days.add(day);
    }
  }
  const ids = new Set();
  for (const file of keep) {
    const m = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
    if (m.format !== 't-note-incremental') return;
    for (const f of fields) for (const id of m[f]) ids.add(id);
  }
  for (const file of manifests) if (!keep.has(file)) fs.unlinkSync(path.join(root, file));
  for (const id of fs.readdirSync(objects))
    if (/^[a-f0-9]{64}$/.test(id) && !ids.has(id)) fs.unlinkSync(path.join(objects, id));
}
function readSnapshot(file) {
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (m.format !== 't-note-incremental') return m;
  for (const key of fields)
    m[key] = m[key].flatMap((id) => {
      if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw Error('Invalid backup block');
      const bytes = fs.readFileSync(path.join(path.dirname(file), 'objects', id));
      if (hash(bytes) !== id) throw Error('Backup block checksum mismatch');
      return JSON.parse(bytes.toString('utf8'));
    });
  return { ...m, format: 't-note-library' };
}
module.exports = { archiveSnapshot, readSnapshot };
