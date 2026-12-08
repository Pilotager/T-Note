'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { rewriteLinks } = require('./index.cjs');

const kinds = ['book', 'tag', 'file', 'note'];
const statuses = new Set(['none', 'active', 'onHold', 'completed', 'dropped']);
const tagColors = {
  default: '#767676',
  red: '#db2828',
  orange: '#f2711c',
  yellow: '#fbbd08',
  olive: '#b5cc18',
  green: '#21ba45',
  teal: '#00b5ad',
  blue: '#2185d0',
  violet: '#6435c9',
  purple: '#a333c8',
  pink: '#e03997',
  brown: '#a5673f',
  grey: '#767676',
  black: '#1b1c1d',
};
const marker = 'jsonBackupSourceRecordsV1';
const digest = (text) => createHash('sha256').update(text).digest('hex');
const noteId = (source) => 'ink-' + digest(source);
const isTimestamp = (value) => Number.isSafeInteger(value) && value >= 0 && value < 8640000000000000;

function realDirectory(p) {
  const info = fs.lstatSync(p, { throwIfNoEntry: false });
  return Boolean(info?.isDirectory() && !info.isSymbolicLink());
}

function dataDirectory(selected) {
  const root = path.resolve(selected);
  if (!realDirectory(root)) throw new Error('Select a JSON backup folder.');
  const candidate = path.basename(root) === 'data' ? root : path.join(root, 'data');
  if (!realDirectory(candidate) || !kinds.some((k) => realDirectory(path.join(candidate, k)))) {
    throw new Error(
      'Choose a backup containing data/note, data/book, data/tag, or data/file.',
    );
  }
  return candidate;
}

function readInventory(root, stats, issue) {
  const records = Object.fromEntries(kinds.map((k) => [k, new Map()]));
  for (const bucket of ['', ...kinds]) {
    const dir = path.join(root, bucket);
    if (!realDirectory(dir)) continue;
    const files = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'));
    files.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of files) {
      const name = path.join(bucket, entry.name),
        file = path.join(root, name);
      const raw = fs.readFileSync(file);
      let doc;
      try {
        doc = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, ''));
      } catch {
        stats.skipped++;
        issue('Invalid JSON: ' + name);
        continue;
      }
      const id = doc?._id;
      const type = typeof id === 'string' ? id.split(':', 1)[0] : null;
      if (
        doc?._deleted ||
        !kinds.includes(type) ||
        !id.startsWith(type + ':') ||
        id.length <= type.length + 1 ||
        id.length > 128
      ) {
        stats.skipped++;
        continue;
      }
      if (bucket && type !== bucket) {
        stats.skipped++;
        issue('Record type does not match directory: ' + name);
        continue;
      }
      const seq = parseInt(String(doc._rev || '').split('-')[0], 10) || 0;
      const prior = records[type].get(id);
      if (prior) {
        stats.duplicates++;
        if (prior.seq > seq || (prior.seq === seq && prior.updatedAt >= (doc.updatedAt || 0))) continue;
      }
      const item = { id, name, seq, updatedAt: doc.updatedAt || 0 };
      if (type === 'file') {
        // Do not retain every base64 image throughout an import.
        item.file = file;
        item.checksum = digest(raw);
      } else item.doc = doc;
      records[type].set(id, item);
    }
  }
  return records;
}

function attachmentBytes(doc) {
  const attachment = doc._attachments?.index;
  if (!attachment) return null;
  const value = attachment.data;
  let bytes;
  if (typeof value === 'string') {
    const base64 = value.replace(/\s+/g, '');
    if (!base64 || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
    bytes = Buffer.from(base64, 'base64');
  } else if (
    value?.type === 'Buffer' &&
    Array.isArray(value.data) &&
    value.data.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  ) {
    bytes = Buffer.from(value.data);
  } else return null;
  if (Number.isFinite(doc.contentLength) && doc.contentLength !== bytes.length) return null;
  if (
    typeof attachment.digest === 'string' &&
    attachment.digest.startsWith('md5-') &&
    'md5-' + createHash('md5').update(bytes).digest('base64') !== attachment.digest
  )
    return null;
  return bytes;
}

function importJsonBackup(library, directory) {
  const root = dataDirectory(directory);
  const stats = {
    notes: 0,
    books: 0,
    tags: 0,
    attachments: 0,
    templates: 0,
    duplicates: 0,
    skipped: 0,
    unresolved: 0,
    warnings: [],
  };
  function issue(message) {
    if (stats.warnings.length < 24 && !stats.warnings.includes(message)) stats.warnings.push(message);
  }
  const records = readInventory(root, stats, issue);
  return library.transaction(() => {
    const snapshot = library.load();
    const existingNotes = new Set(snapshot.notes.map((n) => n.id));
    const existingBooks = new Set(snapshot.books.map((b) => b.id));
    const existingTags = new Map(snapshot.tags.map((t) => [t.id, t]));
    const templateList = [...(snapshot.prefs.templates || [])];
    const existingTemplates = new Set(templateList.map((t) => t.id));
    const oldMarker = Object.keys(snapshot.prefs).find(key => key.endsWith('SourceRecordsV1'));
    const saved = snapshot.prefs[marker] || snapshot.prefs[oldMarker] || {};
    const maps = { books: { ...saved.books }, tags: { ...saved.tags }, files: { ...saved.files } };
    function skip(item, why) {
      stats.skipped++;
      issue(item.name + ': ' + why);
    }
    function unresolved(why) {
      stats.unresolved++;
      issue(why);
    }
    const validBookItems = new Map();
    for (const [id, item] of records.book) {
      if (typeof item.doc.name !== 'string' || !item.doc.name.trim()) skip(item, 'Missing notebook name');
      else validBookItems.set(id, item);
    }
    const badBooks = new Set(),
      newBooks = new Set();
    for (const [start, startItem] of validBookItems) {
      if (newBooks.has(start)) continue;
      if (maps.books[start] && existingBooks.has(maps.books[start])) {
        stats.duplicates++;
        continue;
      }
      if (badBooks.has(start)) continue;
      const chain = [],
        seen = new Set();
      let current = start,
        parent = null;
      while (current) {
        if (maps.books[current] && existingBooks.has(maps.books[current])) {
          parent = maps.books[current];
          break;
        }
        if (badBooks.has(current) || seen.has(current)) {
          for (const item of chain) {
            badBooks.add(item.id);
            skip(item, 'Cyclic notebook hierarchy');
          }
          chain.length = 0;
          break;
        }
        const item = validBookItems.get(current);
        if (!item) {
          unresolved(startItem.name + ': Missing parent notebook, imported at top level');
          break;
        }
        seen.add(current);
        chain.push(item);
        current = item.doc.parentBookId || null;
      }
      for (const item of chain.reverse()) {
        const { name, order, icon } = item.doc;
        const book = library.command('book.create', {
          name,
          parentId: parent,
          ...(Number.isFinite(order) ? { position: order } : {}),
        });
        maps.books[item.id] = parent = book.id;
        existingBooks.add(book.id);
        newBooks.add(item.id);
        stats.books++;
        if (icon) issue('Custom notebook artwork uses the default notebook icon.');
      }
    }
    for (const [id, item] of records.tag) {
      if (maps.tags[id] && existingTags.has(maps.tags[id])) {
        stats.duplicates++;
        continue;
      }
      const { name, color } = item.doc;
      if (typeof name !== 'string' || !name.trim()) {
        skip(item, 'Missing tag name');
        continue;
      }
      const tag = library.command('tag.create', {
        name,
        color: Object.hasOwn(tagColors, color) ? tagColors[color] : tagColors.default,
      });
      maps.tags[id] = tag.id;
      if (existingTags.has(tag.id)) stats.duplicates++;
      else stats.tags++;
      existingTags.set(tag.id, tag);
    }
    for (const [id, item] of records.file) {
      if (maps.files[id] && library.attachment(maps.files[id])) {
        stats.duplicates++;
        continue;
      }
      const raw = fs.readFileSync(item.file);
      if (digest(raw) !== item.checksum)
        throw new Error('The backup changed during import. Retry with a stable copy.');
      const doc = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, ''));
      const bytes = attachmentBytes(doc);
      const mime = doc.contentType || doc._attachments?.index?.content_type;
      if (
        typeof doc.name !== 'string' ||
        !doc.name.trim() ||
        !bytes ||
        typeof mime !== 'string' ||
        !/^image\/[a-z\d.+-]+$/i.test(mime)
      ) {
        skip(item, 'Unsupported attachment metadata, missing bytes, or failed checksum');
        continue;
      }
      const asset = library.command('attachment.add', { name: doc.name, mime, data: bytes });
      maps.files[id] = asset.id;
      stats.attachments++;
    }
    const validNotes = new Map();
    for (const [id, item] of records.note) {
      const d = item.doc;
      if (
        typeof d.body !== 'string' ||
        typeof d.title !== 'string' ||
        (d.doctype && d.doctype !== 'markdown') ||
        typeof d.bookId !== 'string'
      ) {
        skip(item, 'Unrecognized or encrypted note');
        continue;
      }
      validNotes.set(id, item);
    }
    function remap(url) {
      const m = /^(?!https?:|file:|ftp:)[a-z][a-z0-9+.-]*:\/\/(note|file)(?:\/|:)([^#?]+)([?#].*)?$/i.exec(url);
      if (!m) return url;
      let raw;
      try {
        raw = decodeURIComponent(m[2]);
      } catch {
        return url;
      }
      const type = m[1].toLowerCase(),
        id = raw.startsWith(type + ':') ? raw : type + ':' + raw;
      const suffix = m[3] || '';
      if (type === 'file' && maps.files[id]) return 't-note-asset://file/' + maps.files[id] + suffix;
      if (
        type === 'note' &&
        (existingNotes.has(noteId(id)) ||
          (validNotes.has(id) && validNotes.get(id).doc.bookId !== 'template'))
      )
        return 't-note://note/' + noteId(id) + suffix;
      unresolved('An internal link or attachment has no imported target. The original URL was retained.');
      return url;
    }
    for (const [id, item] of validNotes) {
      const d = item.doc,
        stableId = noteId(id);
      if (existingNotes.has(stableId) || existingTemplates.has(stableId)) {
        stats.duplicates++;
        continue;
      }
      const sourceTags = Array.isArray(d.tags) ? d.tags : [];
      const tagIds = sourceTags.map((key) => maps.tags[key]).filter((key) => existingTags.has(key));
      if (tagIds.length !== sourceTags.length) unresolved('One or more referenced tags were missing.');
      const status = statuses.has(d.status) ? d.status : 'none';
      const body = rewriteLinks(d.body, remap);
      if (d.bookId === 'template') {
        templateList.push({
          id: stableId,
          name: d.title || 'Untitled',
          category: 'Custom',
          body,
          status,
          tags: tagIds.map((k) => existingTags.get(k).name),
        });
        existingTemplates.add(stableId);
        stats.templates++;
        continue;
      }
      const mapped = maps.books[d.bookId];
      const trashed = d.bookId === 'trash',
        bookId = mapped && existingBooks.has(mapped) ? mapped : 'inbox';
      if (!trashed && bookId === 'inbox' && !mapped)
        unresolved('A note referenced a missing notebook and was placed in Inbox.');
      const createdAt = isTimestamp(d.createdAt)
        ? d.createdAt
        : isTimestamp(d.updatedAt)
          ? d.updatedAt
          : Date.now();
      const updatedAt = isTimestamp(d.updatedAt) ? d.updatedAt : createdAt;
      library.insertImportedNote({
        id: stableId,
        title: d.title,
        body,
        bookId,
        tagIds,
        status,
        pinned: d.pinned === true,
        trashed,
        createdAt,
        updatedAt,
      });
      existingNotes.add(stableId);
      stats.notes++;
    }
    if (stats.templates) library.command('prefs.set', { key: 'templates', value: templateList });
    if (JSON.stringify(maps) !== JSON.stringify(saved))
      library.command('prefs.set', { key: marker, value: maps });
    return stats;
  });
}

module.exports = { importJsonBackup };
