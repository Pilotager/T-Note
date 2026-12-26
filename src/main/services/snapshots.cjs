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
  const { notes, revisions, attachments, ...header } = snapshot;
  const manifest = { ...header, format: 't-note-incremental', savedAt: Date.now() };
  const temp = target + '.' + crypto.randomUUID() + '.tmp';
  const fd = fs.openSync(temp, 'wx', 0o600);
  try {
    try {
      const write = (text) => fs.writeFileSync(fd, text);
      write(JSON.stringify(header).slice(0, -1));
      for (const [field, rows] of Object.entries({ notes, revisions, attachments })) {
        const ids = (manifest[field] = []);
        write(',' + JSON.stringify(field) + ':[');
        let chunk = [],
          size = 0;
        function flush() {
          if (!chunk.length) return;
          const text = '[' + chunk.join(',') + ']';
          const id = hash(text),
            file = path.join(objects, id);
          // Reuse blocks from interrupted attempts. Repair truncated/corrupt ones.
          if (!fs.existsSync(file) || hash(fs.readFileSync(file)) !== id) atomicFile(file, text);
          write((ids.length ? ',' : '') + text.slice(1, -1));
          ids.push(id);
          chunk = [];
          size = 0;
        }
        for (const row of rows) {
          const encoded = JSON.stringify(row);
          chunk.push(encoded);
          size += encoded.length;
          if (field === 'attachments' || chunk.length >= 64 || size >= 512 * 1024) flush();
        }
        flush();
        write(']');
      }
      write('}');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, target);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  const key = new Date().toISOString().slice(0, 13);
  const filename = path.join(root, key + '.json');
  atomicFile(filename, manifest);
  const manifests = fs
    .readdirSync(root)
    .filter((s) => /^\d{4}-\d\d-\d\dT\d\d\.json$/.test(s))
    .sort()
    .reverse();
  if (manifests.length <= 48) return filename;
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
    if (m.format !== 't-note-incremental') return filename;
    for (const f of fields) for (const id of m[f]) ids.add(id);
  }
  for (const file of manifests) if (!keep.has(file)) fs.unlinkSync(path.join(root, file));
  for (const id of fs.readdirSync(objects))
    if (/^[a-f0-9]{64}$/.test(id) && !ids.has(id)) fs.unlinkSync(path.join(objects, id));
  return filename;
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
