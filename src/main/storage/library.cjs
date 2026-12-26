'use strict';

const { DatabaseSync } = require('node:sqlite');
const { randomUUID, createHash } = require('node:crypto');
const { mkdirSync } = require('node:fs');
const { join, basename } = require('node:path');

const { rewriteLinks } = require('./rewrite-links.cjs');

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
  const body = rewriteLinks(
    record.body,
    (url) => {
      if (url.startsWith(source + '://note/') || url.startsWith(source + '://note:'))
        return target + url.slice(source.length);
      if (url.startsWith(source + '-asset://file/')) return target + url.slice(source.length);
      return url;
    },
    { bareLinks: true },
  );
  return { ...record, body };
}

function openLibrary(directory, profileName = 'T-Note', readOnly = false) {
  const profileScheme = profileName.toLowerCase();
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(join(directory, 'notes.sqlite3'), { readOnly });
  if (!readOnly) {
    db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    PRAGMA cache_size=-16000;
    PRAGMA temp_store=MEMORY;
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
      pinned INTEGER NOT NULL, trashed INTEGER NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL,
      excerpt TEXT, taskCount INTEGER, checkedTaskCount INTEGER
    );
    CREATE INDEX IF NOT EXISTS notes_by_book ON notes(bookId,trashed,updatedAt);
    CREATE INDEX IF NOT EXISTS notes_by_list ON notes(trashed,pinned DESC,updatedAt DESC);
    CREATE TABLE IF NOT EXISTS note_tags (
      noteId TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
      tagId TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
      PRIMARY KEY(noteId,tagId)
    );
    CREATE INDEX IF NOT EXISTS note_tags_by_tag ON note_tags(tagId);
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
    const noteCols = new Set(
      db
        .prepare('PRAGMA table_info(notes)')
        .all()
        .map((c) => c.name),
    );
    if (!noteCols.has('excerpt')) db.exec('ALTER TABLE notes ADD COLUMN excerpt TEXT');
    if (!noteCols.has('taskCount')) db.exec('ALTER TABLE notes ADD COLUMN taskCount INTEGER');
    if (!noteCols.has('checkedTaskCount')) db.exec('ALTER TABLE notes ADD COLUMN checkedTaskCount INTEGER');

    if (
      !db
        .prepare('PRAGMA table_info(revisions)')
        .all()
        .some((c) => c.name === 'label')
    )
      db.exec('ALTER TABLE revisions ADD COLUMN label TEXT');
    if (!noteCols.has('version')) db.exec('ALTER TABLE notes ADD COLUMN version INTEGER NOT NULL DEFAULT 1');
    // The local generation is independent of user-editable dates and sync wire data.
    db.exec(`
    CREATE TABLE IF NOT EXISTS agent_changes(
      id TEXT PRIMARY KEY,noteId TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
      client TEXT NOT NULL, action TEXT NOT NULL, time INTEGER NOT NULL, beforeNote TEXT, version INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recovery(key TEXT PRIMARY KEY,noteId TEXT NOT NULL,patch TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS recovery_changes(
      key TEXT NOT NULL REFERENCES recovery(key) ON DELETE CASCADE, delta TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS recovery_by_key ON recovery_changes(key);
    CREATE TABLE IF NOT EXISTS generations(singleton INTEGER PRIMARY KEY, seq INTEGER NOT NULL);
    INSERT OR IGNORE INTO generations VALUES(1,1);
    CREATE TRIGGER IF NOT EXISTS note_insert_seq AFTER INSERT ON notes BEGIN
      UPDATE generations SET seq=seq+1 WHERE singleton=1;
      UPDATE notes SET version=(SELECT seq FROM generations WHERE singleton=1) WHERE rowid=new.rowid;
    END;
    CREATE TRIGGER IF NOT EXISTS note_update_seq AFTER UPDATE OF title,body,createdAt,updatedAt,bookId,pinned,status,trashed ON notes BEGIN
      UPDATE generations SET seq=seq+1 WHERE singleton=1;
      UPDATE notes SET version=(SELECT seq FROM generations WHERE singleton=1) WHERE rowid=new.rowid;
    END;
  `);
    // A persistent identity shared by the writer and the read-only backup worker.
    // An aborted transaction must roll back its marker as well as the changed rows.
    db.exec(
      'CREATE TABLE IF NOT EXISTS backup_state(singleton INTEGER PRIMARY KEY, token TEXT NOT NULL);' +
        'INSERT OR IGNORE INTO backup_state VALUES(1,hex(randomblob(16)));',
    );
    for (const table of [
      'notes',
      'books',
      'tags',
      'note_tags',
      'prefs',
      'attachments',
      'revisions',
      'agent_changes',
    ]) {
      for (const op of ['INSERT', 'UPDATE', 'DELETE']) {
        db.exec(
          'CREATE TRIGGER IF NOT EXISTS backup_' +
            table +
            '_' +
            op +
            ' AFTER ' +
            op +
            ' ON ' +
            table +
            ' BEGIN UPDATE backup_state SET token=hex(randomblob(16)) WHERE singleton=1; END;',
        );
      }
    }
  }
  let hasFts = false;
  try {
    if (!readOnly)
      db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
        noteId UNINDEXED, title, body, tagNames, tokenize = 'trigram'
      );
    `);
    if (!readOnly)
      db.exec(
        "CREATE VIRTUAL TABLE IF NOT EXISTS notes_pairs USING fts5(grams,detail=none,content='',contentless_delete=1)",
      );
    hasFts =
      !readOnly ||
      db.prepare("SELECT count(*) c FROM sqlite_master WHERE name IN ('notes_pairs','notes_fts')").get().c ===
        2;
  } catch {
    hasFts = false;
  }
  const statements = new Map();
  const MAX_STATEMENTS = 128;
  function sql(query) {
    const cached = statements.get(query);
    if (cached) return cached;
    const stmt = db.prepare(query);
    statements.set(query, stmt);
    if (statements.size > MAX_STATEMENTS) {
      statements.delete(statements.keys().next().value);
    }
    return stmt;
  }
  function adhoc(query) {
    return db.prepare(query);
  }
  function extractNoteLinks(body) {
    const targets = new Set();
    for (const match of String(body || '').matchAll(/t-note:\/\/(?:note\/|note:)([^#?)\s"'<>]+)/gi)) {
      try {
        targets.add(decodeURIComponent(match[1]));
      } catch {
        targets.add(match[1]);
      }
    }
    return [...targets];
  }
  const { countMarkdownTasks: countNoteTasks } = require('../../shared/markdown-structure.cjs');
  function noteRowId(id) {
    return sql('SELECT rowid FROM notes WHERE id=?').get(id)?.rowid;
  }
  function indexText(n, rowid, tagNames) {
    const key = /\p{Script=Han}/u.test(n.title) ? require('./phonetic.cjs').keys(n.title) : '';
    const title = n.title.normalize('NFKC') + key,
      body = n.body.normalize('NFKC');
    sql('INSERT INTO notes_fts(rowid,noteId,title,body,tagNames) VALUES(?,?,?,?,?)').run(
      rowid,
      n.id,
      title,
      body,
      tagNames,
    );
    const pairs = new Set();
    for (const match of (title + '\n' + tagNames + '\n' + body).matchAll(/(?=(\p{Script=Han}{2}))/gu))
      pairs.add(match[1]);
    sql('INSERT INTO notes_pairs(rowid,grams) VALUES(?,?)').run(rowid, [...pairs].join(' '));
  }
  function syncNoteIndexes(n, opts = { links: true, fts: true }) {
    if (opts.links !== false) {
      sql('DELETE FROM note_links WHERE sourceId=?').run(n.id);
      if (!n.trashed) {
        for (const targetId of extractNoteLinks(n.body)) {
          if (targetId && targetId !== n.id) {
            sql('INSERT OR IGNORE INTO note_links(sourceId,targetId) VALUES(?,?)').run(n.id, targetId);
          }
        }
      }
    }
    if (hasFts && opts.fts !== false) {
      const rid = opts.rowid ?? noteRowId(n.id);
      if (rid == null) return;
      const tagNames = sql('SELECT t.name FROM tags t JOIN note_tags nt ON nt.tagId=t.id WHERE nt.noteId=?')
        .all(n.id)
        .map((r) => r.name)
        .join(' ');
      sql('DELETE FROM notes_fts WHERE rowid=?').run(rid);
      sql('DELETE FROM notes_pairs WHERE rowid=?').run(rid);
      indexText(n, rid, tagNames);
    }
  }
  function removeNoteIndexes(id, rowid) {
    sql('DELETE FROM note_links WHERE sourceId=?').run(id);
    if (hasFts) {
      const rid = rowid ?? noteRowId(id);
      if (rid != null) {
        sql('DELETE FROM notes_fts WHERE rowid=?').run(rid);
        sql('DELETE FROM notes_pairs WHERE rowid=?').run(rid);
      }
    }
  }
  function rebuildIndexes() {
    transaction(() => {
      sql('DELETE FROM note_links').run();
      if (hasFts) db.exec('DELETE FROM notes_fts; DELETE FROM notes_pairs;');
      const tagNamesByNote = new Map();
      for (const row of sql(
        'SELECT nt.noteId, t.name FROM note_tags nt JOIN tags t ON t.id = nt.tagId',
      ).all()) {
        const list = tagNamesByNote.get(row.noteId);
        if (list) list.push(row.name);
        else tagNamesByNote.set(row.noteId, [row.name]);
      }
      for (const row of sql('SELECT rowid, * FROM notes').all()) {
        const n = noteFrom(row, []);
        if (!n.trashed) {
          for (const targetId of extractNoteLinks(n.body)) {
            if (targetId && targetId !== n.id) {
              sql('INSERT OR IGNORE INTO note_links(sourceId,targetId) VALUES(?,?)').run(n.id, targetId);
            }
          }
        }
        if (hasFts) {
          indexText(n, row.rowid, (tagNamesByNote.get(n.id) || []).join(' '));
        }
      }
    });
  }
  let mutationCounter = 0;
  const decisionCounts = new Map();
  const discovery = require('./discovery.cjs');
  const suggestions = discovery.createSuggestions(sql);
  let depth = 0;
  function transaction(fn) {
    if (depth) return fn();
    db.exec(readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE');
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
  function computeCatalogMeta(body) {
    const counts = countNoteTasks(body);
    return {
      excerpt: makeExcerpt(body, 250),
      taskCount: counts.total,
      checkedTaskCount: counts.checked,
    };
  }
  if (!readOnly) {
    sql('INSERT OR IGNORE INTO books(id,name,parentId,position) VALUES(?,?,NULL,0)').run(INBOX, 'Inbox');
    const needsMetaBackfill = sql(
      'SELECT EXISTS(SELECT 1 FROM notes WHERE taskCount IS NULL OR excerpt IS NULL) AS x',
    ).get().x;
    if (needsMetaBackfill) {
      transaction(() => {
        const upd = sql('UPDATE notes SET excerpt=?, taskCount=?, checkedTaskCount=? WHERE id=?');
        for (const row of sql(
          'SELECT id, body FROM notes WHERE taskCount IS NULL OR excerpt IS NULL',
        ).all()) {
          const meta = computeCatalogMeta(translateNoteLinks(row, profileScheme).body);
          upd.run(meta.excerpt, meta.taskCount, meta.checkedTaskCount, row.id);
        }
      });
    }
    if (hasFts) {
      const noteCount = sql('SELECT COUNT(*) AS c FROM notes').get().c;
      const alignedCount = sql(
        'SELECT COUNT(*) AS c FROM notes n JOIN notes_fts f ON f.rowid = n.rowid AND f.noteId = n.id',
      ).get().c;
      const ftsCount = sql('SELECT COUNT(*) AS c FROM notes_fts').get().c;
      const pairCount = sql('SELECT count(*) AS c FROM notes_pairs').get().c;
      if (noteCount !== pairCount || noteCount !== alignedCount || noteCount !== ftsCount) rebuildIndexes();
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
  function allPrefs() {
    return Object.fromEntries(
      sql('SELECT * FROM prefs')
        .all()
        .map((p) => [p.key, JSON.parse(p.value)]),
    );
  }
  function allBooks() {
    return sql('SELECT * FROM books ORDER BY position, rowid')
      .all()
      .map((b) => ({ ...b }));
  }
  function allTags() {
    return sql('SELECT * FROM tags ORDER BY name COLLATE NOCASE')
      .all()
      .map((t) => ({ ...t }));
  }
  function noteCount() {
    return sql('SELECT COUNT(*) AS c FROM notes').get().c;
  }
  function defaultBook() {
    const id = preference('defaultBookId', INBOX);
    return sql('SELECT id FROM books WHERE id=?').get(id)?.id ?? INBOX;
  }
  function noteFrom(row, tagIds) {
    return translateNoteLinks(
      {
        id: row.id,
        version: row.version,
        title: row.title,
        body: row.body,
        bookId: row.bookId,
        status: row.status,
        pinned: Boolean(row.pinned),
        trashed: Boolean(row.trashed),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        tagIds,
      },
      profileScheme,
    );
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
    return { notes, books: allBooks(), tags: allTags(), prefs: allPrefs() };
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
    const meta = computeCatalogMeta(n.body);
    sql(
      'INSERT INTO notes(id,title,body,bookId,status,pinned,trashed,createdAt,updatedAt,excerpt,taskCount,checkedTaskCount) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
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
      meta.excerpt,
      meta.taskCount,
      meta.checkedTaskCount,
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
  const MAX_REVISIONS_PER_NOTE = 80;
  function saveRevision(n) {
    sql('INSERT INTO revisions(id,noteId,createdAt,snapshot) VALUES(?,?,?,?)').run(
      randomUUID(),
      n.id,
      n.updatedAt,
      JSON.stringify(n),
    );
    const list = sql(
      'SELECT rowid,createdAt FROM revisions WHERE noteId=? AND label IS NULL ORDER BY rowid DESC LIMIT 81',
    ).all(n.id);
    if (list.length > MAX_REVISIONS_PER_NOTE) {
      // Keep recent entries, then prefer a spread of hourly and daily checkpoints.
      const anchors = new Set();
      const buckets = new Set();
      for (const row of list.slice(40)) {
        const block = Math.abs(Date.now() - row.createdAt) < 86400000 ? 3600000 : 86400000;
        const bucket = Math.floor(row.createdAt / block);
        if (!buckets.has(bucket) && anchors.size < 40) {
          anchors.add(row.rowid);
          buckets.add(bucket);
        }
      }
      const oldest = list.reverse().find((r) => !anchors.has(r.rowid));
      sql('DELETE FROM revisions WHERE rowid=?').run(oldest.rowid);
    }
  }
  function updateNote(p) {
    const previous = note(p.id);
    if (p.expectedVersion != null && previous.version !== p.expectedVersion)
      throw new Error('This note was modified in another window. Reload it before saving.');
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
    const titleChanged = previous.title !== next.title;
    const bodyChanged = previous.body !== next.body;
    const trashedChanged = previous.trashed !== next.trashed;
    const tagsChanged =
      previous.tagIds.length !== next.tagIds.length || previous.tagIds.some((t, i) => t !== next.tagIds[i]);
    const hasContentChange =
      titleChanged ||
      bodyChanged ||
      previous.status !== next.status ||
      previous.bookId !== next.bookId ||
      previous.pinned !== next.pinned ||
      trashedChanged ||
      tagsChanged;
    if (!hasContentChange && previous.createdAt === next.createdAt && previous.updatedAt === next.updatedAt)
      return previous;
    if (titleChanged || bodyChanged) saveRevision(previous);
    const updatedAt = Object.hasOwn(p, 'updatedAt')
      ? next.updatedAt
      : hasContentChange
        ? Math.max(Date.now(), previous.updatedAt + 1)
        : previous.updatedAt;
    if (bodyChanged) {
      const meta = computeCatalogMeta(next.body);
      sql(
        'UPDATE notes SET title=?,body=?,bookId=?,status=?,pinned=?,trashed=?,createdAt=?,updatedAt=?,excerpt=?,taskCount=?,checkedTaskCount=? WHERE id=?',
      ).run(
        next.title,
        next.body,
        next.bookId,
        next.status,
        +next.pinned,
        +next.trashed,
        next.createdAt,
        updatedAt,
        meta.excerpt,
        meta.taskCount,
        meta.checkedTaskCount,
        next.id,
      );
    } else {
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
    }
    if (Object.hasOwn(p, 'tagIds')) setTags(next.id, next.tagIds);
    const saved = note(next.id);
    const needLinks = bodyChanged || trashedChanged;
    const needFts = titleChanged || bodyChanged || tagsChanged;
    if (needLinks || needFts) syncNoteIndexes(saved, { links: needLinks, fts: needFts });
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
    if (ids.length > 500) {
      const out = new Map();
      for (let i = 0; i < ids.length; i += 500)
        for (const [k, v] of noteTagsMap(ids.slice(i, i + 500))) out.set(k, v);
      return out;
    }
    const map = new Map();
    if (!ids.length) return map;
    const placeholders = ids.map(() => '?').join(',');
    for (const row of adhoc(`SELECT noteId, tagId FROM note_tags WHERE noteId IN (${placeholders})`).all(
      ...ids,
    )) {
      if (!map.has(row.noteId)) map.set(row.noteId, []);
      map.get(row.noteId).push(row.tagId);
    }
    return map;
  }
  function notesByIds(ids) {
    if (!Array.isArray(ids) || !ids.length) return [];
    const unique = [...new Set(ids)];
    if (unique.length > 500) {
      const result = [];
      for (let i = 0; i < unique.length; i += 500) result.push(...notesByIds(unique.slice(i, i + 500)));
      return result;
    }
    const placeholders = unique.map(() => '?').join(',');
    const rows = adhoc(`SELECT * FROM notes WHERE id IN (${placeholders})`).all(...unique);
    const tagsByNote = noteTagsMap(rows.map((r) => r.id));
    const byIdMap = new Map(rows.map((r) => [r.id, noteFrom(r, tagsByNote.get(r.id) || [])]));
    return unique.map((id) => byIdMap.get(id)).filter(Boolean);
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
    const total = adhoc(`SELECT COUNT(*) AS count FROM notes n ${clause}`).get(...params).count;
    const rows = adhoc(
      `SELECT n.id, n.title, n.excerpt, n.bookId, n.status, n.pinned, n.trashed, n.createdAt, n.updatedAt ` +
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
        excerpt: String(r.excerpt || '').slice(0, 240),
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
  function searchNotes({
    ids,
    terms,
    offset = 0,
    query = '',
    exclude = [],
    bookId,
    tagId,
    status,
    includeTrashed = false,
    onlyTrashed = false,
    limit = 100,
  } = {}) {
    const q = String(query || '').trim();
    const max = Math.min(500, Math.max(1, Number(limit) || 100));
    if (!q && !terms?.length) return [];
    const extraWhere = [];
    const extraParams = [];
    if (Array.isArray(ids)) {
      if (!ids.length) return [];
      extraWhere.push('n.id IN (SELECT value FROM json_each(?))');
      extraParams.push(JSON.stringify(ids));
    }
    if (onlyTrashed) extraWhere.push('n.trashed = 1');
    else if (!includeTrashed) extraWhere.push('n.trashed = 0');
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
    const tokens = terms || [
      ...q
        .split(/\s+/)
        .filter(Boolean)
        .map((value) => ({ value })),
      ...exclude
        .slice(0, 12)
        .filter(Boolean)
        .map((value) => ({ value, exclude: true })),
    ];
    const indexed = [];
    const quote = (s) => '"' + s.replace(/"/g, '""') + '"';
    const positive = tokens.filter((t) => !t.exclude);
    for (const { value, field, exclude } of tokens) {
      const v = String(value).normalize('NFKC').toLowerCase();
      if (field === 'is' || field === 'has') {
        const special = {
          tasks: 'n.taskCount>n.checkedTaskCount',
          untagged: 'NOT EXISTS(SELECT 1 FROM note_tags WHERE noteId=n.id)',
          recent: "n.updatedAt>=unixepoch('now','-7 day')*1000",
          inbox: "n.bookId='inbox'",
          attachment: "instr(n.body,'t-note-asset://file/')>0",
          ai: 'EXISTS(SELECT 1 FROM agent_changes WHERE noteId=n.id)',
          broken:
            'EXISTS(SELECT 1 FROM note_links l LEFT JOIN notes t ON t.id=l.targetId WHERE l.sourceId=n.id AND (t.id IS NULL OR t.trashed))',
          orphan: 'NOT EXISTS(SELECT 1 FROM note_links l WHERE l.targetId=n.id OR l.sourceId=n.id)',
        };
        extraWhere.push((exclude ? 'NOT ' : '') + '(' + (Object.hasOwn(special, v) ? special[v] : '0') + ')');
        continue;
      }
      if (!exclude && hasFts && /^\p{Script=Han}{2}$/u.test(v)) {
        extraWhere.push('n.rowid IN (SELECT rowid FROM notes_pairs WHERE notes_pairs MATCH ?)');
        extraParams.push(quote(v));
      }
      if (!exclude && hasFts && [...v].length >= 3) {
        indexed.push((field === 'body' ? 'body : ' : '') + quote(v));
        continue;
      }
      const clauses = [
        hasFts && /^[a-z0-9]/.test(v)
          ? 'instr(lower((SELECT body FROM notes_fts WHERE rowid=n.rowid)), ?) > 0'
          : 'instr(lower(n.body), ?) > 0',
      ];
      extraParams.push(v);
      if (field !== 'body') {
        clauses.push(
          hasFts
            ? 'instr(lower((SELECT title FROM notes_fts WHERE rowid=n.rowid)), ?) > 0'
            : 'instr(lower(n.title), ?) > 0',
          'EXISTS (SELECT 1 FROM note_tags j JOIN tags t ON j.tagId=t.id WHERE j.noteId=n.id AND lower(t.name)=?)',
        );
        extraParams.push(v, v);
      }
      extraWhere.push((exclude ? 'NOT ' : '') + '(' + clauses.join(' OR ') + ')');
    }
    const filters = extraWhere.join(' AND ') || '1=1';
    const skip = Math.max(0, Math.floor(Number(offset) || 0));
    const clean = (s) =>
      String(s || '')
        .replace(/\s+/g, ' ')
        .trim();
    if (indexed.length) {
      return adhoc(
        "SELECT f.noteId AS id, bm25(notes_fts,4,1,2) AS rank, snippet(notes_fts,2,'','','…',20) AS snippet " +
          'FROM notes_fts f JOIN notes n ON n.rowid=f.rowid WHERE notes_fts MATCH ? AND ' +
          filters +
          ' ORDER BY rank,n.id LIMIT ? OFFSET ?',
      )
        .all(indexed.join(' AND '), ...extraParams, max, skip)
        .map((r) => ({ id: r.id, rank: r.rank, snippet: clean(r.snippet) }));
    }
    const first = (positive[0]?.value || '').toLowerCase();
    return adhoc(
      'SELECT n.id, instr(lower(n.body), ?) AS pos, substr(n.body,max(1,instr(lower(n.body),?)-40),180) AS snippet ' +
        'FROM notes n WHERE ' +
        filters +
        ' ORDER BY n.updatedAt DESC,n.id LIMIT ? OFFSET ?',
    )
      .all(first, first, ...extraParams, max, skip)
      .map((r) => ({ id: r.id, rank: 0, snippet: (r.pos > 41 ? '…' : '') + clean(r.snippet) }));
  }
  function allTasks({ bookId, checked, due, limit } = {}) {
    const result = [];
    const { scan } = require('../../shared/markdown-tools.cjs');
    for (const n of sql(
      'SELECT id,title,body,version,bookId FROM notes WHERE trashed=0 AND taskCount>0 ORDER BY updatedAt DESC',
    ).iterate()) {
      if (bookId && n.bookId !== bookId) continue;
      for (const t of scan(n.body).tasks) {
        if ((checked != null && t.checked !== checked) || (due && t.due !== due)) continue;
        result.push({ ...t, id: n.id, title: n.title, version: n.version, bookId: n.bookId });
        if (limit && result.length >= limit) return result;
      }
    }
    return result;
  }
  function backlinksFor(id, summary = false) {
    if (summary) {
      const needle = 't-note://note/' + id;
      const hits = sql(
        "SELECT n.id,n.title,n.bookId,n.status,n.taskCount,n.checkedTaskCount,substr(n.body,max(1,instr(n.body,?)-80),240) AS context,1+length(substr(n.body,1,instr(n.body,?)))-length(replace(substr(n.body,1,instr(n.body,?)),char(10),'')) AS line FROM note_links l JOIN notes n ON n.id=l.sourceId WHERE l.targetId=? AND n.trashed=0 ORDER BY n.updatedAt DESC",
      ).all(needle, needle, needle, id);
      const tags = noteTagsMap(hits.map((h) => h.id));
      return hits.map((h) => ({ ...h, tagIds: tags.get(h.id) || [] }));
    }
    const rows = sql(
      'SELECT n.* FROM note_links l JOIN notes n ON n.id = l.sourceId WHERE l.targetId=? AND n.trashed=0 ORDER BY n.updatedAt DESC',
    ).all(id);
    if (!rows.length) return [];
    const tagsByNote = noteTagsMap(rows.map((r) => r.id));
    return rows.map((r) => noteFrom(r, tagsByNote.get(r.id) || []));
  }
  function loadCatalog() {
    const grouped = new Map();
    for (const { noteId, tagId } of sql('SELECT noteId, tagId FROM note_tags ORDER BY rowid').all()) {
      const list = grouped.get(noteId);
      if (list) list.push(tagId);
      else grouped.set(noteId, [tagId]);
    }
    const notes = sql(
      'SELECT id, version, title, excerpt, taskCount, checkedTaskCount, bookId, status, pinned, trashed, createdAt, updatedAt FROM notes ORDER BY updatedAt DESC, rowid DESC',
    )
      .all()
      .map((n) => ({
        id: n.id,
        title: n.title,
        version: n.version,
        excerpt: n.excerpt || '',
        numOfTasks: n.taskCount || 0,
        numOfCheckedTasks: n.checkedTaskCount || 0,
        bookId: n.bookId,
        status: n.status,
        pinned: Boolean(n.pinned),
        trashed: Boolean(n.trashed),
        createdAt: n.createdAt,
        updatedAt: n.updatedAt,
        tagIds: grouped.get(n.id) ?? [],
      }));
    return {
      notes,
      books: allBooks(),
      tags: allTags(),
      prefs: allPrefs(),
    };
  }
  function dispatch(name, p) {
    switch (name) {
      case 'capture.save': {
        if (!p.destination)
          return createNote({ ...p, title: p.title || p.body.trim().split('\n')[0].slice(0, 80) });
        const target = p.destination === 'today' ? dispatch('daily.open', {}) : note(p.destination.slice(5));
        if (target.trashed) throw Error('Note is in Trash');
        const text = [p.title && '## ' + p.title, p.body].filter(Boolean).join('\n\n');
        return updateNote({
          id: target.id,
          body: [target.body, text].filter(Boolean).join('\n\n'),
          tagIds: [...new Set([...target.tagIds, ...p.tagIds])],
        });
      }
      case 'daily.get':
      case 'daily.open': {
        const { dateKey } = require('../../shared/markdown-tools.cjs');
        const day = p.date || dateKey();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || dateKey(new Date(day + 'T12:00:00')) !== day)
          throw Error('Invalid date.');
        const key = 'daily:' + day;
        const id = preference(key, null);
        const existing = id && sql('SELECT id FROM notes WHERE id=? AND trashed=0').get(id);
        if (existing) return note(id);
        if (name === 'daily.get') return null;
        // Older templates may still have a carry marker. Never duplicate a live task.
        const text = String(preference('dailyTemplate', '## {{date}}\n\n'))
          .replaceAll('{{date}}', day)
          .replaceAll('{{tasks}}', '');
        const created = createNote({
          title: day,
          body: text,
          bookId:
            (preference('dailyBook', null) &&
              sql('SELECT id FROM books WHERE id=?').get(preference('dailyBook'))?.id) ||
            defaultBook(),
        });
        dispatch('prefs.set', { key, value: created.id });
        return created;
      }
      case 'agent.record': {
        const reviewId = randomUUID();
        sql('INSERT INTO agent_changes VALUES(?,?,?,?,?,?,?)').run(
          reviewId,
          p.id,
          String(p.client).slice(0, 120),
          p.action,
          Date.now(),
          p.before ? JSON.stringify(p.before) : null,
          note(p.id).version,
        );
        return reviewId;
      }
      case 'agent.overview': {
        const count = sql('SELECT count(*) AS n FROM agent_changes').get().n;
        const pending =
          count && p.reviews?.length
            ? sql('SELECT id FROM agent_changes WHERE id IN (SELECT value FROM json_each(?))')
                .all(JSON.stringify(p.reviews.slice(0, 100)))
                .map((r) => r.id)
            : [];
        const notes = [];
        if (p.ids?.length) {
          const rows = sql(
            'SELECT id, version, taskCount, checkedTaskCount FROM notes WHERE trashed=0 AND id IN (SELECT value FROM json_each(?))',
          ).all(JSON.stringify(p.ids.slice(0, 100)));
          for (const row of rows) {
            let decision = decisionCounts.get(row.id);
            if (decision?.version !== row.version) {
              const source = sql("SELECT body FROM notes WHERE id=? AND instr(body,'decision')>0").get(
                row.id,
              );
              const open = source
                ? require('../decisions.cjs')
                    .listDecisions(source.body)
                    .filter((d) => !d.selected)
                : [];
              decision = { version: row.version, undecided: open.length, line: open[0]?.line };
              decisionCounts.set(row.id, decision);
              if (decisionCounts.size > 100) decisionCounts.delete(decisionCounts.keys().next().value);
            }
            notes.push({ ...row, ...decision });
          }
        }
        return { count, pending, notes };
      }
      case 'agent.list':
        return sql(
          'SELECT a.id,a.noteId,a.client,a.action,a.time,n.title FROM agent_changes a JOIN notes n ON n.id=a.noteId ORDER BY time DESC,a.rowid DESC',
        ).all();
      case 'agent.detail': {
        const row = byId('agent_changes', p.id);
        const current = note(row.noteId);
        return { before: JSON.parse(row.beforeNote), current, stale: row.version !== current.version };
      }
      case 'agent.resolve': {
        const { before, current, stale } = dispatch('agent.detail', p);
        if (p.reject || typeof p.body === 'string') {
          if (stale) throw Error('This note has changed. Review the current version first.');
          if (p.reject && !before) updateNote({ id: current.id, trashed: true });
          else if (p.reject)
            updateNote({ ...before, updatedAt: Date.now(), expectedVersion: current.version });
          else updateNote({ id: current.id, body: p.body, expectedVersion: current.version });
        }
        sql('DELETE FROM agent_changes WHERE id=?').run(p.id);
        return current.id;
      }
      case 'task.list':
        return allTasks(p);
      case 'task.toggle': {
        const n = note(p.id);
        if (n.trashed) throw Error('Note is in Trash');
        return updateNote({
          id: n.id,
          body: require('../../shared/markdown-tools.cjs').toggle(n.body, p),
          expectedVersion: p.expectedVersion,
        });
      }
      case 'note.get':
        return note(p.id);
      case 'note.getMany':
        return notesByIds(p.ids);
      case 'note.list':
        return listNotes(p);
      case 'reference.make':
        return require('../../shared/markdown-tools.cjs').makeReference(note(p.id), p.anchor);
      case 'reference.resolve':
        return require('../../shared/markdown-tools.cjs').resolveReference(note(p.id), p.anchor);
      case 'library.health': {
        const existing = new Set(
          sql('SELECT id FROM attachments')
            .all()
            .map((x) => x.id),
        );
        const refs = collectAttachmentRefs();
        const duplicates = [];
        const groups = new Map();
        let unindexed = 0,
          badCounts = 0;
        for (const n of sql('SELECT id,title,body,taskCount,checkedTaskCount FROM notes').iterate()) {
          const { total, checked } = countNoteTasks(n.body);
          if (n.taskCount !== total || n.checkedTaskCount !== checked) badCounts++;
          if (n.body.trim()) {
            const key = createHash('sha256').update(n.body).digest('hex');
            if (groups.has(key)) duplicates.push({ id: n.id, title: n.title, other: groups.get(key) });
            else groups.set(key, n.id);
          }
        }
        if (hasFts)
          unindexed = sql(
            'SELECT count(*) c FROM notes n LEFT JOIN notes_fts f ON f.rowid=n.rowid AND f.noteId=n.id LEFT JOIN notes_pairs p ON p.rowid=n.rowid WHERE f.rowid IS NULL OR p.rowid IS NULL',
          ).get().c;
        const broken = sql(
          'SELECT l.sourceId AS id,n.title,l.targetId FROM note_links l JOIN notes n ON n.id=l.sourceId LEFT JOIN notes t ON t.id=l.targetId WHERE t.id IS NULL OR t.trashed',
        ).all();
        return {
          sqlite: sql('PRAGMA quick_check').get().quick_check,
          foreignKeys: sql('PRAGMA foreign_key_check').all().length,
          duplicates,
          broken,
          badCounts,
          unindexed: hasFts ? unindexed : noteCount(),
          missing: [...refs.keys()].filter((id) => !existing.has(id)),
          orphans: [...existing].filter((id) => !refs.has(id)).length,
        };
      }
      case 'library.reindex': {
        for (const row of sql('SELECT id,body FROM notes').all()) {
          const m = computeCatalogMeta(row.body);
          sql('UPDATE notes SET taskCount=?,checkedTaskCount=?,excerpt=? WHERE id=?').run(
            m.taskCount,
            m.checkedTaskCount,
            m.excerpt,
            row.id,
          );
        }
        rebuildIndexes();
        return true;
      }
      case 'links.inspect': {
        const target = note(p.id);
        const missing = sql(
          'SELECT DISTINCT l.targetId AS id,count(*) AS count FROM note_links l LEFT JOIN notes n ON l.targetId=n.id WHERE n.id IS NULL OR n.trashed=1 GROUP BY l.targetId',
        ).all();
        const mentions = [];
        if (target.title.trim()) {
          for (const n of sql(
            'SELECT id,title,body FROM notes WHERE id!=? AND trashed=0 AND instr(lower(body),lower(?))>0 AND NOT EXISTS(SELECT 1 FROM note_links l WHERE l.sourceId=notes.id AND l.targetId=?) LIMIT 150',
          ).iterate(p.id, target.title, p.id)) {
            const i = n.body.toLowerCase().indexOf(target.title.toLowerCase());
            mentions.push({
              id: n.id,
              title: n.title,
              line: n.body.slice(0, i).split('\n').length,
              context: n.body.slice(Math.max(0, i - 48), i + 90),
            });
          }
        }
        return { related: dispatch('note.related', p), missing, mentions };
      }
      case 'links.plan': {
        const target = note(p.id);
        if (target.trashed) throw Error('Note is in Trash');
        const source = p.oldId || target.id;
        const changes = [];
        const url = 't-note://note/' + source;
        const matches = (s) => s === url || s.startsWith(url + '#');
        for (const n of sql(
          'SELECT id,title,body,version FROM notes JOIN note_links ON notes.id=note_links.sourceId WHERE targetId=? AND trashed=0',
        ).iterate(source)) {
          const body = rewriteLinks(
            n.body,
            (s, image) => (!image && matches(s) ? 't-note://note/' + target.id + s.slice(url.length) : s),
            { bareLinks: true, label: (s) => (matches(s) ? target.title || 'Untitled' : null) },
          );
          if (body !== n.body) changes.push({ id: n.id, expectedVersion: n.version, body, title: n.title });
        }
        return changes;
      }
      case 'note.related':
        return sql(
          "SELECT n.id,n.title,n.excerpt,CASE WHEN l.targetId=? THEN 'incoming' ELSE 'outgoing' END AS direction FROM note_links l JOIN notes n ON n.id=CASE WHEN l.targetId=? THEN l.sourceId ELSE l.targetId END WHERE n.trashed=0 AND (l.targetId=? OR l.sourceId=?)",
        ).all(p.id, p.id, p.id, p.id);
      case 'revision.get': {
        const row = sql('SELECT snapshot FROM revisions WHERE noteId=? AND id=?').get(p.id, p.revisionId);
        if (!row) throw Error('Revision not found.');
        return translateNoteLinks(JSON.parse(row.snapshot), profileScheme);
      }
      case 'note.backlinks':
        return backlinksFor(p.id, p.summary);
      case 'note.discover':
        return discovery.discover(sql, hasFts, p);
      case 'note.suggest':
        return suggestions(p);
      case 'note.peek':
        return discovery.preview(
          sql(
            'SELECT title, status, bookId, taskCount, checkedTaskCount, body FROM notes WHERE id=? AND trashed=0',
          ).get(p.id),
          p.line,
        );
      case 'note.search':
        return searchNotes(p);
      case 'note.create':
        return createNote(p);
      case 'note.update':
        return updateNote(p);
      case 'note.duplicate': {
        const original = note(p.id);
        return createNote({
          ...original,
          id: undefined,
          pinned: false,
          createdAt: undefined,
          updatedAt: undefined,
        });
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
        const history = sql('SELECT snapshot FROM revisions WHERE noteId=?').all(p.id);
        if (history.length && (!p.draft || history.some((r) => JSON.parse(r.snapshot).body?.trim())))
          return false;
        if (sql('SELECT COUNT(*) AS n FROM note_tags WHERE noteId=?').get(p.id).n > 0) return false;
        removeNoteIndexes(p.id);
        sql('DELETE FROM notes WHERE id=?').run(p.id);
        return true;
      }
      case 'replace.preview': {
        if (!p.find || typeof p.find !== 'string') throw Error('Enter text to find.');
        return sql('SELECT id,title,body,version FROM notes WHERE trashed=0 AND instr(body,?)>0')
          .all(p.find)
          .map((n) => {
            const i = n.body.indexOf(p.find);
            return {
              id: n.id,
              version: n.version,
              title: n.title,
              count: n.body.split(p.find).length - 1,
              left: n.body.slice(Math.max(0, i - 50), i),
              right: n.body.slice(i + p.find.length, i + p.find.length + 50),
            };
          });
      }
      case 'note.apply':
        return p.notes.map((change) => {
          if (!Number.isInteger(change.expectedVersion)) throw Error('Missing expected version.');
          if (p.find) {
            const n = note(change.id);
            if (n.trashed) throw Error('Note is in Trash');
            change = {
              id: n.id,
              expectedVersion: change.expectedVersion,
              body: n.body.replaceAll(p.find, () => String(p.replacement ?? '')),
            };
          }
          return updateNote(change);
        });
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
        const affected = sql('SELECT noteId FROM note_tags WHERE tagId=?')
          .all(p.id)
          .map((r) => r.noteId);
        sql('DELETE FROM tags WHERE id=?').run(p.id);
        for (const noteId of affected) {
          sql('UPDATE notes SET status=status WHERE id=?').run(noteId);
          syncNoteIndexes(note(noteId));
        }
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
      case 'revision.name':
        sql('UPDATE revisions SET label=? WHERE id=? AND noteId=?').run(
          String(p.label || '')
            .trim()
            .slice(0, 120) || null,
          p.revisionId,
          p.id,
        );
        return true;
      case 'revision.list':
        if (p.summary)
          return sql(
            'SELECT id,noteId,createdAt,label FROM revisions WHERE noteId=? ORDER BY createdAt DESC,rowid DESC',
          ).all(p.id);
        return sql('SELECT * FROM revisions WHERE noteId=? ORDER BY createdAt DESC,rowid DESC')
          .all(p.id)
          .map((r) => ({
            id: r.id,
            noteId: r.noteId,
            createdAt: r.createdAt,
            snapshot: translateNoteLinks(JSON.parse(r.snapshot), profileScheme),
          }));
      case 'revision.restore': {
        if (p.expectedVersion != null && note(p.id).version !== p.expectedVersion)
          throw Error('The note changed. Reopen revision history.');
        const r = sql('SELECT snapshot FROM revisions WHERE id=? AND noteId=?').get(p.revisionId, p.id);
        if (!r) throw new Error('Revision not found.');
        const n = translateNoteLinks(JSON.parse(r.snapshot), profileScheme);
        if (!sql('SELECT id FROM books WHERE id=?').get(n.bookId)) n.bookId = defaultBook();
        n.tagIds = n.tagIds.filter((id) => sql('SELECT id FROM tags WHERE id=?').get(id));
        return updateNote(n);
      }
      case 'attachment.add':
        return addAttachment(p);
      case 'attachment.list':
        return listAttachments(p);
      case 'attachment.pruneOrphans':
        return pruneOrphanAttachments(p);
      default:
        throw new Error('Unknown library action: ' + name);
    }
  }
  function collectAttachmentRefs(extra = '') {
    const assetRe = /[a-z][a-z0-9-]*-asset:\/\/file\/([A-Za-z0-9_-]+)/gi;
    const refs = new Map();
    const ensure = (id) => {
      let entry = refs.get(id);
      if (!entry) {
        entry = { noteIds: new Set(), inRevisions: false };
        refs.set(id, entry);
      }
      return entry;
    };
    for (const row of sql('SELECT id, body FROM notes').all()) {
      if (!row.body) continue;
      for (const m of row.body.matchAll(assetRe)) ensure(m[1]).noteIds.add(row.id);
    }
    for (const row of sql('SELECT snapshot FROM revisions').all()) {
      if (!row.snapshot) continue;
      for (const m of row.snapshot.matchAll(assetRe)) ensure(m[1]).inRevisions = true;
    }
    const protect = (value) => {
      for (const m of String(value || '').matchAll(assetRe)) ensure(m[1]).inRevisions = true;
    };
    protect(extra);
    for (const row of sql(
      "SELECT beforeNote AS body FROM agent_changes UNION ALL SELECT patch AS body FROM recovery UNION ALL SELECT value AS body FROM prefs WHERE key IN ('templates','dailyTemplate')",
    ).iterate())
      protect(row.body);
    return refs;
  }
  function listAttachments(opts = {}) {
    const refs = collectAttachmentRefs(opts.captureDraft);
    const rows = sql(
      'SELECT id, name, mime, length(bytes) AS size FROM attachments ORDER BY size DESC, id ASC',
    ).all();
    let totalBytes = 0;
    let orphanCount = 0;
    let orphanBytes = 0;
    const items = rows.map((row) => {
      const ref = refs.get(row.id);
      const noteIds = ref ? [...ref.noteIds] : [];
      const referencedInRevisions = Boolean(ref?.inRevisions);
      const orphan = noteIds.length === 0 && !referencedInRevisions;
      const size = Number(row.size) || 0;
      totalBytes += size;
      if (orphan) {
        orphanCount++;
        orphanBytes += size;
      }
      return {
        id: row.id,
        name: row.name || row.id,
        mime: row.mime || 'application/octet-stream',
        size,
        noteCount: noteIds.length,
        noteIds,
        referencedInRevisions,
        orphan,
      };
    });
    return {
      items,
      totalCount: items.length,
      totalBytes,
      orphanCount,
      orphanBytes,
    };
  }
  function pruneOrphanAttachments(opts = {}) {
    const summary = listAttachments(opts);
    const orphans = summary.items.filter((a) => a.orphan);
    if (!orphans.length) return { deletedCount: 0, freedBytes: 0 };
    let freedBytes = 0;
    transaction(() => {
      const del = sql('DELETE FROM attachments WHERE id=?');
      for (const item of orphans) {
        del.run(item.id);
        freedBytes += item.size;
      }
    });
    mutationCounter++;
    if (opts?.vacuum !== false) {
      try {
        db.exec('VACUUM');
      } catch {}
    }
    return { deletedCount: orphans.length, freedBytes };
  }
  // Consume these iterators inside the same read transaction as the backup token.
  function backupRows() {
    function* notes() {
      const tags = sql('SELECT tagId FROM note_tags WHERE noteId=? ORDER BY rowid');
      for (const row of sql('SELECT * FROM notes ORDER BY rowid').iterate()) {
        const value = noteFrom(
          row,
          tags.all(row.id).map((t) => t.tagId),
        );
        delete value.version;
        yield value;
      }
    }
    function* revisions() {
      for (const r of sql('SELECT * FROM revisions ORDER BY rowid').iterate())
        yield { ...r, snapshot: translateNoteLinks(JSON.parse(r.snapshot), profileScheme) };
    }
    function* attachments() {
      for (const a of sql('SELECT * FROM attachments ORDER BY rowid').iterate())
        yield { id: a.id, name: a.name, mime: a.mime, data: Buffer.from(a.bytes).toString('base64') };
    }
    return {
      format: backupFormat,
      version: 1,
      books: allBooks(),
      tags: allTags(),
      prefs: allPrefs(),
      agentReviews: sql(
        'SELECT id,noteId,client,action,time,beforeNote FROM agent_changes ORDER BY rowid',
      ).all(),
      notes: notes(),
      revisions: revisions(),
      attachments: attachments(),
    };
  }
  function dumpLight() {
    const data = load();
    for (const n of data.notes) delete n.version;
    return {
      format: backupFormat,
      version: 1,
      ...data,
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
  function dump() {
    const data = dumpLight();
    return {
      ...data,
      agentReviews: sql('SELECT id,noteId,client,action,time,beforeNote FROM agent_changes ORDER BY rowid')
        .all()
        .map((row) => ({ ...row })),
      revisions: sql('SELECT * FROM revisions ORDER BY createdAt,rowid')
        .all()
        .map((r) => ({ ...r, snapshot: translateNoteLinks(JSON.parse(r.snapshot), profileScheme) })),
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
      if (hasFts) db.exec('DELETE FROM notes_fts; DELETE FROM notes_pairs;');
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
        if (r.label) dispatch('revision.name', { id: r.noteId, revisionId: r.id, label: r.label });
      }
      for (const row of data.agentReviews || []) {
        if (!noteRowId(row.noteId)) continue;
        // Generations are local. Keep restored reviews as comparisons only.
        sql('INSERT INTO agent_changes VALUES(?,?,?,?,?,?,?)').run(
          row.id,
          row.noteId,
          row.client,
          row.action,
          row.time,
          row.beforeNote,
          -1,
        );
      }
      for (const [key, value] of Object.entries({ ...data.prefs }))
        sql('INSERT INTO prefs(key,value) VALUES(?,?)').run(key, JSON.stringify(value));
    });
    mutationCounter++;
    return load();
  }
  const READ_ONLY_COMMANDS = new Set([
    'replace.preview',
    'agent.list',
    'agent.overview',
    'agent.detail',
    'daily.get',
    'task.list',
    'library.health',
    'links.inspect',
    'links.plan',
    'reference.make',
    'reference.resolve',
    'note.related',
    'revision.get',
    'note.get',
    'note.getMany',
    'note.list',
    'note.backlinks',
    'note.discover',
    'note.suggest',
    'note.peek',
    'note.search',
    'book.list',
    'tag.list',
    'prefs.get',
    'revision.list',
    'attachment.list',
  ]);
  return {
    applySyncChanges({ notes, attachments }, namespace) {
      if (
        !notes.changed.length &&
        !notes.removed.length &&
        !attachments.changed.length &&
        !attachments.removed.length
      )
        return;
      transaction(() => {
        for (const item of attachments.changed)
          if (addAttachment(item).id !== item.id) throw Error('Invalid attachment.');
        for (const item of notes.changed) {
          const updated = translateNoteLinks(item, namespace);
          if (noteRowId(item.id) != null) updateNote(updated);
          else insertNote(updated);
        }
        for (const id of notes.removed) {
          removeNoteIndexes(id);
          sql('DELETE FROM notes WHERE id=?').run(id);
        }
        for (const id of attachments.removed) sql('DELETE FROM attachments WHERE id=?').run(id);
      });
      mutationCounter++;
    },
    stageDraft(key, id, patch, delta) {
      if (delta && sql('SELECT 1 FROM recovery WHERE key=?').get(key)) {
        sql('INSERT INTO recovery_changes VALUES(?,?)').run(key, JSON.stringify(delta));
        return;
      }
      sql('INSERT OR REPLACE INTO recovery VALUES(?,?,?)').run(key, id, JSON.stringify(patch));
    },
    clearDraft(key) {
      sql('DELETE FROM recovery WHERE key=?').run(key);
    },
    recoverDrafts() {
      return transaction(() => {
        const ids = [];
        for (const r of sql('SELECT * FROM recovery').all()) {
          const patch = JSON.parse(r.patch);
          for (const row of sql('SELECT delta FROM recovery_changes WHERE key=? ORDER BY rowid').all(r.key)) {
            patch.body = require('../../shared/change-set.cjs').applyChanges(
              patch.body,
              JSON.parse(row.delta),
            );
          }
          const original = sql('SELECT * FROM notes WHERE id=?').get(r.noteId);
          if (['title', 'body'].some((k) => typeof patch[k] === 'string' && patch[k] !== original?.[k])) {
            const copy = createNote({
              title: (patch.title || original?.title || 'Untitled') + ' (recovered)',
              body: patch.body ?? original?.body ?? '',
              bookId: original?.bookId,
            });
            ids.push(copy.id);
          }
          sql('DELETE FROM recovery WHERE key=?').run(r.key);
        }
        if (ids.length) mutationCounter++;
        return ids;
      });
    },
    load,
    loadCatalog,
    prefs: allPrefs,
    pref: preference,
    books: allBooks,
    tags: allTags,
    noteCount,
    noteMetadata(ids) {
      const meta = sql(
        'SELECT id,version,updatedAt,status,pinned,trashed,bookId FROM notes WHERE id IN (SELECT value FROM json_each(?))',
      ).all(JSON.stringify(ids));
      const tags = sql(
        'SELECT noteId,tagId FROM note_tags WHERE noteId IN (SELECT value FROM json_each(?)) ORDER BY rowid',
      ).all(JSON.stringify(ids));
      const byId = new Map(meta.map((r) => [r.id, { ...r, tagIds: [] }]));
      for (const row of tags) byId.get(row.noteId)?.tagIds.push(row.tagId);
      return [...byId.values()];
    },
    mutationSeq: () => mutationCounter,
    command: (name, p = {}) => {
      if (READ_ONLY_COMMANDS.has(name)) return dispatch(name, p);
      return transaction(() => {
        const res = dispatch(name, p);
        mutationCounter++;
        return res;
      });
    },
    insertImportedNote: (note) =>
      transaction(() => {
        const res = insertNote(note);
        mutationCounter++;
        return res;
      }),
    attachment,
    transaction,
    backupRows,
    backupToken: () => sql('SELECT token FROM backup_state WHERE singleton=1').get().token,
    dump: () => transaction(dump),
    dumpLight: () => transaction(dumpLight),
    restore,
    close: () => {
      try {
        if (!readOnly) db.exec('PRAGMA optimize');
      } catch {}
      db.close();
    },
  };
}
module.exports = { openLibrary, translateNoteLinks };
