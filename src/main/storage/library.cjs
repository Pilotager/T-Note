'use strict';

const { DatabaseSync } = require('node:sqlite');
const { randomUUID, createHash } = require('node:crypto');
const { mkdirSync } = require('node:fs');
const { join, basename } = require('node:path');

const { rewriteLinks } = require('../exchange/index.cjs');

const STATUS = new Set(['none', 'active', 'onHold', 'completed', 'dropped']);
const INBOX = 'inbox';
const backupFormat = 't-note-library';

function requiredName(value) {
  const name = String(value ?? '').trim();
  if (!name) throw new Error('A name is required.');
  return name;
}

// The source namespace is recorded in the profile name or backup format.
function translateNoteLinks(record, source, target = 't-note') {
  if (!source || source === target || !record?.body?.includes(source)) return record;
  const body = rewriteLinks(record.body, (url) => {
    if (url.startsWith(source + '://note/') || url.startsWith(source + '://note:'))
      return target + url.slice(source.length);
    if (url.startsWith(source + '-asset://file/')) return target + url.slice(source.length);
    return url;
  }, { bareLinks: true });
  return { ...record, body };
}

function openLibrary(directory, profileName = 'T-Note') {
  const profileScheme = profileName.toLowerCase();
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(join(directory, 'notes.sqlite3'));
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, parentId TEXT REFERENCES books(id) DEFERRABLE INITIALLY DEFERRED,
      position REAL NOT NULL, icon TEXT NOT NULL DEFAULT 'notebook'
    );
    CREATE TABLE IF NOT EXISTS tags (id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, color TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, bookId TEXT NOT NULL REFERENCES books(id),
      status TEXT NOT NULL CHECK(status IN ('none','active','onHold','completed','dropped')),
      pinned INTEGER NOT NULL, trashed INTEGER NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS notes_by_book ON notes(bookId,trashed,updatedAt);
    CREATE TABLE IF NOT EXISTS note_tags (
      noteId TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
      tagId TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
      PRIMARY KEY(noteId,tagId)
    );
    CREATE TABLE IF NOT EXISTS revisions (
      id TEXT PRIMARY KEY, noteId TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
      createdAt INTEGER NOT NULL, snapshot TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS revisions_by_note ON revisions(noteId,createdAt);
    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, bytes BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS prefs (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS note_links (
      sourceId TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
      targetId TEXT NOT NULL,
      PRIMARY KEY(sourceId, targetId)
    );
    CREATE INDEX IF NOT EXISTS note_links_by_target ON note_links(targetId);
  `);
  let hasFts = false;
  try {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
        noteId UNINDEXED, title, body, tagNames, tokenize = 'trigram'
      );
    `);
    hasFts = true;
  } catch {
    hasFts = false;
  }
  const statements = new Map();
  function sql(query) {
    if (!statements.has(query)) statements.set(query, db.prepare(query));
    return statements.get(query);
  }
  function extractNoteLinks(body) {
    const targets = new Set();
    for (const match of String(body || '').matchAll(
      /t-note:\/\/(?:note\/|note:)([^#?)\s"'<>]+)/gi,
    )) {
      try {
        targets.add(decodeURIComponent(match[1]));
      } catch {
        targets.add(match[1]);
      }
    }
    return [...targets];
  }
  function countNoteTasks(body) {
    let total = 0;
    let checked = 0;
    let inFence = false;
    let fenceChar = '';
    let fenceLen = 0;
    for (const line of String(body || '').split('\n')) {
      const fence = line.match(/^\s*(`{3,}|~{3,})/);
      if (fence) {
        const ch = fence[1][0];
        const len = fence[1].length;
        if (!inFence) {
          inFence = true;
          fenceChar = ch;
          fenceLen = len;
        } else if (ch === fenceChar && len >= fenceLen && /^\s*(`{3,}|~{3,})\s*$/.test(line)) {
          inFence = false;
        }
        continue;
      }
      if (inFence) continue;
      const m = line.match(/^\s*(?:[-+*]|\d+[.)])\s+\[([ xX])\]\s+/);
      if (m) {
        total++;
        if (m[1] !== ' ') checked++;
      }
    }
    return { total, checked };
  }
  function syncNoteIndexes(n) {
    sql('DELETE FROM note_links WHERE sourceId=?').run(n.id);
    if (!n.trashed) {
      for (const targetId of extractNoteLinks(n.body)) {
        if (targetId && targetId !== n.id) {
          sql('INSERT OR IGNORE INTO note_links(sourceId,targetId) VALUES(?,?)').run(n.id, targetId);
        }
      }
    }
    if (hasFts) {
      const tagNames = sql(
        'SELECT t.name FROM tags t JOIN note_tags nt ON nt.tagId=t.id WHERE nt.noteId=?',
      )
        .all(n.id)
        .map((r) => r.name)
        .join(' ');
      sql('DELETE FROM notes_fts WHERE noteId=?').run(n.id);
      sql('INSERT INTO notes_fts(noteId,title,body,tagNames) VALUES(?,?,?,?)').run(
        n.id,
        n.title,
        n.body,
        tagNames,
      );
    }
  }
  function removeNoteIndexes(id) {
    sql('DELETE FROM note_links WHERE sourceId=?').run(id);
    if (hasFts) sql('DELETE FROM notes_fts WHERE noteId=?').run(id);
  }
  function rebuildIndexes() {
    sql('DELETE FROM note_links').run();
    if (hasFts) sql('DELETE FROM notes_fts').run();
    for (const row of sql('SELECT * FROM notes').all()) {
      syncNoteIndexes(noteFrom(row, []));
    }
  }
  sql('INSERT OR IGNORE INTO books(id,name,parentId,position) VALUES(?,?,NULL,0)').run(INBOX, 'Inbox');
  if (hasFts) {
    const noteCount = sql('SELECT COUNT(*) AS c FROM notes').get().c;
    const ftsCount = sql('SELECT COUNT(*) AS c FROM notes_fts').get().c;
    if (noteCount !== ftsCount) rebuildIndexes();
  }
  let depth = 0;
  function transaction(fn) {
    if (depth) return fn();
    db.exec('BEGIN IMMEDIATE');
    depth++;
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    } finally {
      depth--;
    }
  }
  function byId(table, id) {
    const row = sql('SELECT * FROM ' + table + ' WHERE id=?').get(id);
    if (!row) throw new Error('The ' + table + ' item no longer exists.');
    return { ...row };
  }
  function requireBook(id) {
    return byId('books', id).id;
  }
  function preference(key, fallback) {
    const row = sql('SELECT value FROM prefs WHERE key=?').get(key);
    return row ? JSON.parse(row.value) : fallback;
  }
  function defaultBook() {
    const id = preference('defaultBookId', INBOX);
    return sql('SELECT id FROM books WHERE id=?').get(id)?.id ?? INBOX;
  }
  function noteFrom(row, tagIds) {
    return translateNoteLinks({ ...row, pinned: Boolean(row.pinned), trashed: Boolean(row.trashed), tagIds }, profileScheme);
  }
  function note(id) {
    return noteFrom(
      byId('notes', id),
      sql('SELECT tagId FROM note_tags WHERE noteId=? ORDER BY rowid')
        .all(id)
        .map((x) => x.tagId),
    );
  }
  function load() {
    const grouped = new Map();
    for (const { noteId, tagId } of sql('SELECT noteId, tagId FROM note_tags ORDER BY rowid').all()) {
      if (!grouped.has(noteId)) grouped.set(noteId, []);
      grouped.get(noteId).push(tagId);
    }
    const notes = sql('SELECT * FROM notes ORDER BY updatedAt DESC,rowid DESC')
      .all()
      .map((n) => noteFrom(n, grouped.get(n.id) ?? []));
    const books = sql('SELECT * FROM books ORDER BY position, rowid')
      .all()
      .map((b) => ({ ...b }));
    const tags = sql('SELECT * FROM tags ORDER BY name COLLATE NOCASE')
      .all()
      .map((t) => ({ ...t }));
    const prefs = Object.fromEntries(
      sql('SELECT * FROM prefs')
        .all()
        .map((p) => [p.key, JSON.parse(p.value)]),
    );
    return { notes, books, tags, prefs };
  }
  function validStatus(value) {
    if (!STATUS.has(value)) throw new Error('Unknown note status.');
    return value;
  }
  function setTags(id, tagIds) {
    if (!Array.isArray(tagIds)) throw new Error('Expected a list of tags.');
    sql('DELETE FROM note_tags WHERE noteId=?').run(id);
    for (const tagId of new Set(tagIds))
      sql('INSERT INTO note_tags(noteId,tagId) VALUES(?,?)').run(id, tagId);
  }
  function insertNote(n) {
    sql(
      'INSERT INTO notes(id,title,body,bookId,status,pinned,trashed,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?)',
    ).run(
      n.id,
      n.title,
      n.body,
      n.bookId,
      validStatus(n.status),
      Number(!!n.pinned),
      Number(!!n.trashed),
      n.createdAt,
      n.updatedAt,
    );
    setTags(n.id, n.tagIds);
    const saved = note(n.id);
    syncNoteIndexes(saved);
    return saved;
  }
  function createNote(p) {
    const now = Date.now();
    const id = p.id ?? randomUUID();
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid note ID.');
    return insertNote({
      id,
      title: String(p.title ?? ''),
      body: String(p.body ?? ''),
      bookId: p.bookId ?? defaultBook(),
      status: p.status ?? 'none',
      pinned: !!p.pinned,
      trashed: false,
      tagIds: p.tagIds ?? [],
      createdAt: Number.isFinite(p.createdAt) && p.createdAt > 0 ? Math.trunc(p.createdAt) : now,
      updatedAt: Number.isFinite(p.updatedAt) && p.updatedAt > 0 ? Math.trunc(p.updatedAt) : now,
    });
  }
  function saveRevision(n) {
    sql('INSERT INTO revisions(id,noteId,createdAt,snapshot) VALUES(?,?,?,?)').run(
      randomUUID(),
      n.id,
      n.updatedAt,
      JSON.stringify(n),
    );
  }
  function updateNote(p) {
    const previous = note(p.id);
    if (p.expectedUpdatedAt != null && previous.updatedAt !== p.expectedUpdatedAt)
      throw new Error('This note was modified in another window. Reload it before saving.');
    const next = { ...previous };
    for (const field of ['title', 'body']) if (Object.hasOwn(p, field)) next[field] = String(p[field] ?? '');
    if (Object.hasOwn(p, 'status')) next.status = validStatus(p.status);
    if (Object.hasOwn(p, 'bookId')) next.bookId = requireBook(p.bookId);
    for (const field of ['pinned', 'trashed']) if (Object.hasOwn(p, field)) next[field] = Boolean(p[field]);
    if (Object.hasOwn(p, 'tagIds')) {
      if (!Array.isArray(p.tagIds)) throw new Error('Expected a list of tags.');
      next.tagIds = [...new Set(p.tagIds)];
    }
    if (Object.hasOwn(p, 'createdAt')) {
      const value = Math.trunc(Number(p.createdAt));
      if (!Number.isFinite(value)) throw new Error('Invalid creation time.');
      next.createdAt = value;
    }
    if (Object.hasOwn(p, 'updatedAt')) {
      const value = Math.trunc(Number(p.updatedAt));
      if (!Number.isFinite(value)) throw new Error('Invalid update time.');
      next.updatedAt = value;
    }
    if (JSON.stringify(previous) === JSON.stringify(next)) return previous;
    saveRevision(previous);
    const hasContentChange =
      previous.title !== next.title ||
      previous.body !== next.body ||
      previous.status !== next.status ||
      previous.bookId !== next.bookId ||
      previous.pinned !== next.pinned ||
      previous.trashed !== next.trashed ||
      JSON.stringify(previous.tagIds) !== JSON.stringify(next.tagIds);
    const updatedAt = Object.hasOwn(p, 'updatedAt')
      ? next.updatedAt
      : hasContentChange
        ? Math.max(Date.now(), previous.updatedAt + 1)
        : previous.updatedAt;
    sql(
      'UPDATE notes SET title=?,body=?,bookId=?,status=?,pinned=?,trashed=?,createdAt=?,updatedAt=? WHERE id=?',
    ).run(
      next.title,
      next.body,
      next.bookId,
      next.status,
      +next.pinned,
      +next.trashed,
      next.createdAt,
      updatedAt,
      next.id,
    );
    if (Object.hasOwn(p, 'tagIds')) setTags(next.id, next.tagIds);
    const saved = note(next.id);
    syncNoteIndexes(saved);
    return saved;
  }
  function selectedIds(p) {
    const ids = p.ids ?? (p.id ? [p.id] : []);
    if (!Array.isArray(ids) || !ids.length) throw new Error('Select at least one note.');
    return [...new Set(ids)];
  }
  function descendants(id) {
    return sql(
      'WITH RECURSIVE tree(id) AS (SELECT id FROM books WHERE id=? UNION SELECT b.id FROM books b JOIN tree t ON b.parentId=t.id) SELECT id FROM tree',
    )
      .all(id)
      .map((b) => b.id);
  }
  function writeBook(name, p) {
    const create = name === 'book.create';
    const old = create ? null : byId('books', p.id);
    const id = old?.id ?? randomUUID();
    const parentId = Object.hasOwn(p, 'parentId') ? p.parentId : (old?.parentId ?? null);
    if (parentId !== null) requireBook(parentId);
    if (!create && parentId && descendants(id).includes(parentId))
      throw new Error('A notebook cannot be nested inside itself.');
    const numericPosition =
      p.position ??
      old?.position ??
      sql('SELECT COALESCE(MAX(position),-1)+1 AS n FROM books WHERE parentId IS ?').get(parentId).n;
    if (!Number.isFinite(numericPosition)) throw new Error('Invalid notebook position.');
    const bookName = requiredName(p.name ?? old?.name);
    const icon = String(p.icon ?? old?.icon ?? 'notebook');
    if (id === INBOX && parentId !== null) throw new Error('The default Inbox must stay at the top level.');
    sql(
      'INSERT INTO books(id,name,parentId,position,icon) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,parentId=excluded.parentId,position=excluded.position,icon=excluded.icon',
    ).run(id, bookName, parentId, numericPosition, icon);
    return byId('books', id);
  }
  function attachment(id) {
    const a = sql('SELECT id,name,mime,bytes FROM attachments WHERE id=?').get(id);
    if (!a) return null;
    return { id: a.id, name: a.name, mime: a.mime, data: Buffer.from(a.bytes) };
  }
  function addAttachment(p) {
    if (typeof p.data !== 'string' && !ArrayBuffer.isView(p.data) && !(p.data instanceof ArrayBuffer))
      throw new Error('Expected attachment bytes.');
    const data = typeof p.data === 'string' ? Buffer.from(p.data, 'base64') : Buffer.from(p.data);
    const safeName = basename(String(p.name || 'attachment'));
    const mime = String(p.mime || 'application/octet-stream');
    const id = createHash('sha256')
      .update(data)
      .update('\0' + safeName + '\0' + mime)
      .digest('hex');
    sql('INSERT OR IGNORE INTO attachments(id,name,mime,bytes) VALUES(?,?,?,?)').run(
      id,
      safeName,
      mime,
      data,
    );
    return { id, name: safeName, mime, url: 't-note-asset://file/' + id };
  }
  function makeExcerpt(body, maxLen = 240) {
    return String(body || '')
      .split('\n')
      .filter((s) => s.trim())
      .join(' ')
      .slice(0, maxLen);
  }
  function noteTagsMap(ids) {
    const map = new Map();
    if (!ids.length) return map;
    const placeholders = ids.map(() => '?').join(',');
    for (const row of sql(`SELECT noteId, tagId FROM note_tags WHERE noteId IN (${placeholders})`).all(...ids)) {
      if (!map.has(row.noteId)) map.set(row.noteId, []);
      map.get(row.noteId).push(row.tagId);
    }
    return map;
  }
  function listNotes({
    bookId,
    tagId,
    status,
    pinned,
    includeTrashed = false,
    sort = 'updatedAt',
    desc = true,
    limit = 30,
    offset = 0,
  } = {}) {
    const where = [];
    const params = [];
    if (!includeTrashed) where.push('n.trashed = 0');
    if (bookId) {
      where.push('n.bookId = ?');
      params.push(bookId);
    }
    if (status) {
      where.push('n.status = ?');
      params.push(status);
    }
    if (typeof pinned === 'boolean') {
      where.push('n.pinned = ?');
      params.push(pinned ? 1 : 0);
    }
    if (tagId) {
      where.push('EXISTS (SELECT 1 FROM note_tags nt WHERE nt.noteId = n.id AND nt.tagId = ?)');
      params.push(tagId);
    }
    const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const sortCol =
      sort === 'createdAt' ? 'n.createdAt' : sort === 'title' ? 'n.title COLLATE NOCASE' : 'n.updatedAt';
    const dir = desc ? 'DESC' : 'ASC';
    const max = Math.min(100, Math.max(1, Number(limit) || 30));
    const skip = Math.max(0, Number(offset) || 0);
    const total = sql(`SELECT COUNT(*) AS count FROM notes n ${clause}`).get(...params).count;
    const rows = sql(
      `SELECT n.id, n.title, substr(n.body, 1, 500) AS headBody, n.bookId, n.status, n.pinned, n.trashed, n.createdAt, n.updatedAt ` +
        `FROM notes n ${clause} ORDER BY n.pinned DESC, ${sortCol} ${dir}, n.id ASC LIMIT ? OFFSET ?`,
    ).all(...params, max, skip);
    const tagsByNote = noteTagsMap(rows.map((r) => r.id));
    return {
      total,
      offset: skip,
      limit: max,
      notes: rows.map((r) => ({
        id: r.id,
        title: r.title,
        excerpt: makeExcerpt(r.headBody),
        bookId: r.bookId,
        tagIds: tagsByNote.get(r.id) || [],
        status: r.status,
        pinned: Boolean(r.pinned),
        trashed: Boolean(r.trashed),
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })),
    };
  }
  function searchNotes({ query = '', bookId, tagId, status, limit = 100 } = {}) {
    const q = String(query || '').trim();
    const max = Math.min(500, Math.max(1, Number(limit) || 100));
    if (!q) return [];
    const extraWhere = ['n.trashed = 0'];
    const extraParams = [];
    if (bookId) {
      extraWhere.push('n.bookId = ?');
      extraParams.push(bookId);
    }
    if (status) {
      extraWhere.push('n.status = ?');
      extraParams.push(status);
    }
    if (tagId) {
      extraWhere.push('EXISTS (SELECT 1 FROM note_tags nt WHERE nt.noteId = n.id AND nt.tagId = ?)');
      extraParams.push(tagId);
    }
    const filters = extraWhere.join(' AND ');
    const tokens = q.split(/\s+/).filter(Boolean);
    const canUseFts = hasFts && tokens.every((t) => [...t].length >= 3);
    if (canUseFts) {
      const expr = tokens.map((t) => '"' + t.replace(/"/g, '""') + '"').join(' AND ');
      try {
        return sql(
          "SELECT f.noteId AS id, bm25(notes_fts, 4.0, 1.0, 2.0) AS rank, snippet(notes_fts, 2, '[', ']', '…', 18) AS snippet " +
            'FROM notes_fts f JOIN notes n ON n.id = f.noteId ' +
            `WHERE notes_fts MATCH ? AND ${filters} ORDER BY rank LIMIT ?`,
        )
          .all(expr, ...extraParams, max)
          .map((r) => ({ id: r.id, rank: r.rank, snippet: r.snippet }));
      } catch {}
    }
    const tokenClauses = tokens.map(() => '(lower(n.title) LIKE ? OR lower(n.body) LIKE ?)').join(' AND ');
    const tokenParams = tokens.flatMap((t) => {
      const like = '%' + t.toLowerCase() + '%';
      return [like, like];
    });
    return sql(
      `SELECT n.id, substr(n.body, 1, 180) AS snippet FROM notes n WHERE ${filters} AND ${tokenClauses} ORDER BY n.updatedAt DESC LIMIT ?`,
    )
      .all(...extraParams, ...tokenParams, max)
      .map((r) => ({ id: r.id, rank: 0, snippet: r.snippet }));
  }
  function backlinksFor(id) {
    const rows = sql(
      'SELECT n.id FROM note_links l JOIN notes n ON n.id = l.sourceId WHERE l.targetId=? AND n.trashed=0 ORDER BY n.updatedAt DESC',
    ).all(id);
    return rows.map((r) => note(r.id));
  }
  function loadCatalog() {
    const data = load();
    return {
      ...data,
      notes: data.notes.map((n) => {
        const counts = countNoteTasks(n.body);
        const excerpt = n.body
          .split('\n')
          .filter((s) => s.trim())
          .join(' ')
          .slice(0, 250);
        return {
          id: n.id,
          title: n.title,
          excerpt,
          numOfTasks: counts.total,
          numOfCheckedTasks: counts.checked,
          bookId: n.bookId,
          status: n.status,
          pinned: n.pinned,
          trashed: n.trashed,
          createdAt: n.createdAt,
          updatedAt: n.updatedAt,
          tagIds: n.tagIds,
        };
      }),
    };
  }
  function dispatch(name, p) {
    switch (name) {
      case 'note.get':
        return note(p.id);
      case 'note.list':
        return listNotes(p);
      case 'note.backlinks':
        return backlinksFor(p.id);
      case 'note.search':
        return searchNotes(p);
      case 'note.create':
        return createNote(p);
      case 'note.update':
        return updateNote(p);
      case 'note.duplicate': {
        const original = note(p.id);
        return createNote({ ...original, id: undefined, pinned: false, createdAt: undefined, updatedAt: undefined });
      }
      case 'note.trash':
        return selectedIds(p).map((id) => updateNote({ id, trashed: true }));
      case 'note.restore':
        return selectedIds(p).map((id) =>
          updateNote({ id, trashed: false, ...(p.bookId ? { bookId: p.bookId } : {}) }),
        );
      case 'note.delete': {
        const ids = selectedIds(p);
        for (const id of ids) {
          if (!note(id).trashed) throw new Error('Move the note to Trash before deleting it permanently.');
          removeNoteIndexes(id);
          sql('DELETE FROM notes WHERE id=?').run(id);
        }
        return ids;
      }
      case 'note.discardEmpty': {
        const existing = sql('SELECT * FROM notes WHERE id=?').get(p.id);
        if (!existing || existing.trashed || existing.pinned) return false;
        if (String(existing.title || '').trim() || String(existing.body || '').trim()) return false;
        if (sql('SELECT COUNT(*) AS n FROM note_tags WHERE noteId=?').get(p.id).n > 0) return false;
        removeNoteIndexes(p.id);
        sql('DELETE FROM notes WHERE id=?').run(p.id);
        return true;
      }
      case 'note.bulk':
        return selectedIds(p).map((id) => {
          const changes = { id };
          for (const field of ['status', 'bookId', 'pinned'])
            if (Object.hasOwn(p, field)) changes[field] = p[field];
          if (p.addTagIds || p.removeTagIds)
            changes.tagIds = [...new Set([...note(id).tagIds, ...(p.addTagIds ?? [])])].filter(
              (t) => !(p.removeTagIds ?? []).includes(t),
            );
          return updateNote(changes);
        });
      case 'book.list':
        return sql('SELECT * FROM books ORDER BY position, rowid')
          .all()
          .map((b) => ({ ...b }));
      case 'book.create':
      case 'book.update':
        return writeBook(name, p);
      case 'book.delete': {
        if (p.id === INBOX) throw new Error('The Inbox cannot be deleted.');
        requireBook(p.id);
        const ids = descendants(p.id);
        for (const bid of ids)
          for (const n of sql('SELECT id FROM notes WHERE bookId=?').all(bid))
            updateNote({ id: n.id, bookId: INBOX, trashed: true });
        if (ids.includes(preference('defaultBookId', INBOX)))
          dispatch('prefs.set', { key: 'defaultBookId', value: INBOX });
        for (const bid of ids.reverse()) sql('DELETE FROM books WHERE id=?').run(bid);
        return ids;
      }
      case 'tag.list':
        return sql('SELECT * FROM tags ORDER BY name COLLATE NOCASE')
          .all()
          .map((t) => ({ ...t }));
      case 'tag.create':
      case 'tag.update': {
        const old = name === 'tag.update' ? byId('tags', p.id) : null,
          id = old?.id ?? randomUUID();
        const tagName = requiredName(p.name ?? old?.name);
        const same = sql('SELECT * FROM tags WHERE name=? COLLATE NOCASE').get(tagName);
        if (!old && same) return { ...same };
        const color = String(p.color ?? old?.color ?? '#5c78b8');
        sql(
          'INSERT INTO tags(id,name,color) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,color=excluded.color',
        ).run(id, tagName, color);
        if (name === 'tag.update') {
          for (const row of sql('SELECT noteId FROM note_tags WHERE tagId=?').all(id)) {
            syncNoteIndexes(note(row.noteId));
          }
        }
        return byId('tags', id);
      }
      case 'tag.delete': {
        byId('tags', p.id);
        const affected = sql('SELECT noteId FROM note_tags WHERE tagId=?').all(p.id).map((r) => r.noteId);
        sql('DELETE FROM tags WHERE id=?').run(p.id);
        for (const noteId of affected) syncNoteIndexes(note(noteId));
        return p.id;
      }
      case 'prefs.get':
        return Object.fromEntries(
          sql('SELECT * FROM prefs')
            .all()
            .map((row) => [row.key, JSON.parse(row.value)]),
        );
      case 'prefs.set': {
        const key = requiredName(p.key);
        if (key === 'defaultBookId') requireBook(p.value);
        sql(
          'INSERT INTO prefs(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
        ).run(key, JSON.stringify(p.value));
        return p.value;
      }
      case 'revision.list':
        return sql('SELECT * FROM revisions WHERE noteId=? ORDER BY createdAt DESC,rowid DESC')
          .all(p.id)
          .map((r) => ({
            id: r.id,
            noteId: r.noteId,
            createdAt: r.createdAt,
            snapshot: translateNoteLinks(JSON.parse(r.snapshot), profileScheme),
          }));
      case 'revision.restore': {
        const r = sql('SELECT snapshot FROM revisions WHERE id=? AND noteId=?').get(p.revisionId, p.id);
        if (!r) throw new Error('Revision not found.');
        const n = translateNoteLinks(JSON.parse(r.snapshot), profileScheme);
        if (!sql('SELECT id FROM books WHERE id=?').get(n.bookId)) n.bookId = defaultBook();
        n.tagIds = n.tagIds.filter((id) => sql('SELECT id FROM tags WHERE id=?').get(id));
        return updateNote(n);
      }
      case 'attachment.add':
        return addAttachment(p);
      default:
        throw new Error('Unknown library action: ' + name);
    }
  }
  function dump() {
    const data = load();
    return {
      format: backupFormat,
      version: 1,
      ...data,
      revisions: sql('SELECT * FROM revisions ORDER BY createdAt,rowid')
        .all()
        .map((r) => ({ ...r, snapshot: translateNoteLinks(JSON.parse(r.snapshot), profileScheme) })),
      attachments: sql('SELECT * FROM attachments')
        .all()
        .map((a) => ({
          id: a.id,
          name: a.name,
          mime: a.mime,
          data: Buffer.from(a.bytes).toString('base64'),
        })),
    };
  }
  function restore(data) {
    const source = /^([a-z][a-z0-9-]*note)-library$/.exec(data?.format)?.[1];
    if (
      !source ||
      data.version !== 1 ||
      !['books', 'notes', 'tags', 'attachments', 'revisions'].every((k) => Array.isArray(data[k])) ||
      !data.prefs ||
      typeof data.prefs !== 'object' ||
      Array.isArray(data.prefs)
    )
      throw new Error('Unrecognized T-Note backup.');
    const parents = new Map(data.books.map((b) => [b.id, b.parentId]));
    if (!parents.has(INBOX) || parents.get(INBOX) !== null) throw new Error('Backup is missing the Inbox.');
    for (const b of data.books) {
      const chain = new Set();
      let id = b.id;
      while (id !== null) {
        if (chain.has(id) || !parents.has(id)) throw new Error('Invalid notebook hierarchy.');
        chain.add(id);
        id = parents.get(id);
      }
    }
    transaction(() => {
      db.exec(
        'DELETE FROM note_links; DELETE FROM revisions; DELETE FROM note_tags; DELETE FROM notes; DELETE FROM tags; DELETE FROM books; DELETE FROM attachments; DELETE FROM prefs;',
      );
      if (hasFts) db.exec('DELETE FROM notes_fts;');
      for (const b of data.books)
        sql('INSERT INTO books(id,name,parentId,position,icon) VALUES(?,?,?,?,?)').run(
          b.id,
          requiredName(b.name),
          b.parentId,
          b.position ?? 0,
          b.icon ?? 'notebook',
        );
      for (const t of data.tags)
        sql('INSERT INTO tags(id,name,color) VALUES(?,?,?)').run(t.id, requiredName(t.name), t.color);
      for (const n of data.notes) insertNote(translateNoteLinks(n, source));
      for (const a of data.attachments) {
        const saved = addAttachment(a);
        if (saved.id !== a.id) throw new Error('Corrupt attachment in backup.');
      }
      for (const r of data.revisions) {
        if (
          r.snapshot?.id !== r.noteId ||
          !Array.isArray(r.snapshot?.tagIds) ||
          typeof r.snapshot.body !== 'string'
        )
          throw new Error('Corrupt revision in backup.');
        sql('INSERT INTO revisions(id,noteId,createdAt,snapshot) VALUES(?,?,?,?)').run(
          r.id,
          r.noteId,
          r.createdAt,
          JSON.stringify(translateNoteLinks(r.snapshot, source)),
        );
      }
      for (const [key, value] of Object.entries({ ...data.prefs }))
        sql('INSERT INTO prefs(key,value) VALUES(?,?)').run(key, JSON.stringify(value));
    });
    return load();
  }
  return {
    load,
    loadCatalog,
    command: (name, p = {}) => transaction(() => dispatch(name, p)),
    insertImportedNote: (note) => transaction(() => insertNote(note)),
    attachment,
    transaction,
    dump: () => transaction(dump),
    restore,
    close: () => db.close(),
  };
}
module.exports = { openLibrary, translateNoteLinks };
