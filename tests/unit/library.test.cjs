'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { openLibrary } = require('../../src/main/storage/library.cjs');
const {
  exportNotes,
  importNotes,
  backupLibrary,
  restoreLibrary,
} = require('../../src/main/exchange/index.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-library-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const lib = openLibrary(path.join(root, 'profile'));
  t.after(() => lib.close());
  const folder = (name) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    return dir;
  };
  return { root, lib, folder };
}
test('a previous profile and its backup keep note links, attachments and code examples', (t) => {
  const { root, lib } = fixture(t);
  const { resolveProfile } = require('../../src/main/storage/profile.cjs');
  const dir = path.join(root, 'SampleNote');
  const previous = openLibrary(dir);
  const body =
    '[next](samplenote://note/next) ![pic](samplenote-asset://file/abc)\n' +
    'samplenote://note/next#L2 and `samplenote://note/keep`';
  const expected =
    '[next](t-note://note/next) ![pic](t-note-asset://file/abc)\n' +
    't-note://note/next#L2 and `samplenote://note/keep`';
  previous.command('note.create', { body });
  const backup = previous.dump();
  previous.close();
  const profile = resolveProfile(root);
  assert.deepEqual(profile, { directory: dir, identity: 'SampleNote' });
  const reopened = openLibrary(profile.directory, profile.identity);
  t.after(() => reopened.close());
  assert.equal(reopened.load().notes[0].body, expected);
  lib.restore({ ...backup, format: 'samplenote-library' });
  assert.equal(lib.load().notes[0].body, expected);
});

test('writes, bulk operations and notebook moves are atomic', (t) => {
  const { lib } = fixture(t),
    doit = lib.command;
  const b = doit('book.create', { name: 'Parent' });
  const c = doit('book.create', { name: 'Child', parentId: b.id });
  const tag = doit('tag.create', { name: 'Issue' });
  const one = doit('note.create', { title: 'First', body: '前', bookId: c.id, tagIds: [tag.id] });
  const two = doit('note.create', { title: 'Second' });
  assert.throws(() => doit('book.update', { id: b.id, parentId: c.id }));
  assert.throws(() => doit('note.bulk', { ids: [one.id, 'missing'], status: 'dropped' }));
  assert.equal(lib.load().notes.find((n) => n.id === one.id).status, 'none');
  doit('note.bulk', { ids: [one.id, two.id], status: 'active', addTagIds: [tag.id] });
  assert.deepEqual(
    lib.load().notes.map((n) => n.status),
    ['active', 'active'],
  );
  const modified = doit('note.update', { id: one.id, body: '后' });
  assert.throws(() => doit('note.update', { id: one.id, expectedUpdatedAt: one.updatedAt, body: 'stale' }));
  let history = doit('revision.list', { id: one.id });
  assert.equal(history[0].snapshot.body, '前');
  doit('revision.restore', { id: one.id, revisionId: history[0].id });
  assert.equal(lib.load().notes.find((n) => n.id === one.id).body, '前');
  assert.equal(doit('revision.list', { id: one.id })[0].snapshot.body, modified.body);
  doit('book.delete', { id: b.id });
  let row = lib.load().notes.find((n) => n.id === one.id);
  assert.equal(row.trashed, true);
  assert.equal(row.bookId, 'inbox');
  doit('note.restore', { id: one.id });
  assert.throws(() => doit('note.delete', { id: one.id }));
  assert.equal(lib.load().books.length, 1);
});

test('whole-library backup preserves attachments and revisions, invalid restores roll back', (t) => {
  const { root, lib } = fixture(t);
  const file = path.join(root, 'backup.json'),
    bytes = Buffer.from('test file bytes');
  const a = lib.command('attachment.add', { name: 'A.png', mime: 'image/png', data: bytes });
  const n = lib.command('note.create', { title: '备份', body: 'empty' });
  lib.command('note.update', { id: n.id, body: '![a](' + a.url + ')' });
  lib.command('prefs.set', { key: 'theme', value: 'dark' });
  const before = lib.dump();
  backupLibrary(lib, file);
  lib.command('note.trash', { id: n.id });
  restoreLibrary(lib, file);
  assert.deepEqual(lib.dump(), before);
  const bad = structuredClone(before);
  bad.notes[0].bookId = 'missing';
  assert.throws(() => lib.restore(bad));
  assert.deepEqual(lib.dump(), before);
  const reopened = openLibrary(path.join(root, 'profile'));
  t.after(() => reopened.close());
  assert.deepEqual(reopened.attachment(a.id).data, bytes);
  assert.deepEqual(reopened.load(), lib.load());
});

test('Markdown and HTML export preserve hierarchy, duplicate names, links and image bytes', (t) => {
  const { lib, folder } = fixture(t);
  const b = lib.command('book.create', { name: '研发' });
  const c = lib.command('book.create', { name: '下层', parentId: b.id });
  const first = lib.command('note.create', { bookId: c.id, title: '笔记', body: '目标' });
  const img = lib.command('attachment.add', {
    name: '插图 (1).png',
    mime: 'image/png',
    data: Buffer.from('image bytes'),
  });
  const body =
    '![example](' +
    img.url +
    ')\n\n[other](t-note://note/' +
    first.id +
    '#section)\n\n`[literal](t-note://note/' +
    first.id +
    ')`';
  lib.command('note.create', { bookId: c.id, title: '笔记', body });
  for (const format of ['markdown', 'html']) {
    const dir = folder(format);
    const out = exportNotes(lib, dir, { format, bookId: b.id });
    assert.equal(out.count, 2);
    assert.notEqual(out.paths[0], out.paths[1]);
    const contents = out.paths.map((p) => fs.readFileSync(p, 'utf8'));
    const withImage = contents.find((s) => s.includes('assets/'));
    assert.ok(withImage, contents);
    assert.doesNotMatch(withImage, /t-note-asset:/);
    assert.equal(fs.readFileSync(path.join(dir, '研发', '下层', 'assets', img.name), 'utf8'), 'image bytes');
    const second = exportNotes(lib, dir, { format, bookId: b.id });
    assert.ok(second.paths.every((p) => p.includes('研发 (2)')));
    const dest = lib.command('book.create', { name: 'import-' + format });
    const imported = importNotes(lib, [dir], { bookId: dest.id });
    assert.equal(imported.count, 4);
    const importedWithImg = lib
      .load()
      .notes.find((n) => imported.ids.includes(n.id) && n.body.includes('t-note-asset:'));
    assert.ok(importedWithImg);
    assert.ok(importedWithImg.body.includes(img.url));
    const link = importedWithImg.body.match(/\[other\]\(t-note:\/\/note\/([\da-f-]+)#section\)/);
    assert.ok(link, importedWithImg.body);
    assert.ok(imported.ids.includes(link[1]));
  }
});

test('explicit createdAt and updatedAt edits persist without clobbering timestamps', (t) => {
  const { lib } = fixture(t);
  const created = lib.command('note.create', { title: 'Meta', body: '- [ ] one' });
  const customCreated = new Date(2025, 0, 15, 9, 30, 45).getTime();
  const afterCreated = lib.command('note.update', { id: created.id, createdAt: customCreated });
  assert.equal(afterCreated.createdAt, customCreated);
  assert.equal(afterCreated.updatedAt, created.updatedAt);

  const customUpdated = new Date(2025, 1, 20, 14, 15, 0).getTime();
  const afterUpdated = lib.command('note.update', { id: created.id, updatedAt: customUpdated });
  assert.equal(afterUpdated.createdAt, customCreated);
  assert.equal(afterUpdated.updatedAt, customUpdated);

  assert.throws(() => lib.command('note.update', { id: created.id, createdAt: 'not-a-number' }));
  assert.throws(() => lib.command('note.update', { id: created.id, updatedAt: Number.NaN }));
});

test('note.discardEmpty removes only completely blank untagged unpinned notes', (t) => {
  const { lib } = fixture(t);
  const blank = lib.command('note.create', { title: '   ', body: '\n  ' });
  const titled = lib.command('note.create', { title: 'Keep', body: '' });
  const pinned = lib.command('note.create', { title: '', body: '', pinned: true });
  const tag = lib.command('tag.create', { name: 'Tagged' });
  const tagged = lib.command('note.create', { title: '', body: '', tagIds: [tag.id] });

  assert.equal(lib.command('note.discardEmpty', { id: blank.id }), true);
  assert.equal(lib.command('note.discardEmpty', { id: titled.id }), false);
  assert.equal(lib.command('note.discardEmpty', { id: pinned.id }), false);
  assert.equal(lib.command('note.discardEmpty', { id: tagged.id }), false);

  const ids = lib.load().notes.map((n) => n.id);
  assert.ok(!ids.includes(blank.id));
  assert.ok(ids.includes(titled.id));
  assert.ok(ids.includes(pinned.id));
  assert.ok(ids.includes(tagged.id));
});

test('draft store recovers edits to deleted notes and clears unrecoverable failures without deadlock', (t) => {
  const { createDraftStore } = require('../../src/main/storage/drafts.cjs');
  const { lib } = fixture(t);
  const sent = [];
  const sender = {
    id: 7,
    isDestroyed: () => false,
    send: (ch, payload) => sent.push({ ch, payload }),
  };
  let changed = 0;
  const drafts = createDraftStore({
    getLibrary: () => lib,
    broadcast: () => {},
    onChanged: () => {
      changed++;
    },
  });

  const note = lib.command('note.create', { title: 'Drafted', body: 'initial' });
  drafts.enqueue(sender, {
    id: note.id,
    patch: { title: 'Drafted', body: 'unsaved work' },
    version: note.version,
    token: 1,
  });
  lib.command('note.trash', { id: note.id, trashed: true });
  lib.command('note.delete', { id: note.id });

  assert.doesNotThrow(() => drafts.flush());
  assert.equal(drafts.hasPending(), false);
  assert.ok(changed >= 1);
  const recovered = lib.load().notes.find((n) => n.title.includes('(recovered)'));
  assert.ok(recovered);
  assert.equal(recovered.body, 'unsaved work');

  // Unrecoverable validation error must drop pending entry instead of deadlocking flush
  const note2 = lib.command('note.create', { title: 'Second', body: 'ok' });
  drafts.enqueue(sender, {
    id: note2.id,
    patch: { status: 'invalid-status-value' },
    version: note2.version,
    token: 2,
  });
  assert.doesNotThrow(() => drafts.flush());
  assert.equal(drafts.hasPending(), false);

  // clearWindow cancels pending drafts for closed window
  drafts.enqueue(sender, {
    id: note2.id,
    patch: { body: 'later' },
    version: note2.version,
    token: 3,
  });
  assert.equal(drafts.hasPending(note2.id), true);
  drafts.clearWindow(7);
  assert.equal(drafts.hasPending(note2.id), false);
});

test('SQLite engine skips revisions on metadata-only edits, caps revision retention, and keeps rowid FTS5 aligned', (t) => {
  const { lib } = fixture(t);
  const n = lib.command('note.create', { title: 'Perf', body: 'initial keywordalpha' });
  lib.command('note.update', { id: n.id, pinned: true, status: 'active' });
  assert.equal(lib.command('revision.list', { id: n.id }).length, 0);

  for (let i = 1; i <= 90; i++) {
    lib.command('note.update', { id: n.id, body: 'revision ' + i + ' keywordbeta' });
  }
  const revs = lib.command('revision.list', { id: n.id });
  assert.equal(revs.length, 80);

  const hits = lib.command('note.search', { query: 'keywordbeta' });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, n.id);
  assert.equal(lib.command('note.search', { query: 'keywordalpha' }).length, 0);

  const many = lib.command('note.getMany', { ids: [n.id, 'missing'] });
  assert.equal(many.length, 1);
  assert.equal(many[0].id, n.id);

  // Exclusion terms, trashed-only body search, and short-token contextual snippets
  const trashed = lib.command('note.create', {
    title: 'Trashed note',
    body: 'x'.repeat(120) + ' 架构讨论 archivedtoken secretword',
  });
  lib.command('note.trash', { id: trashed.id });
  assert.equal(lib.command('note.search', { query: 'archivedtoken' }).length, 0);
  const trashHits = lib.command('note.search', { query: 'archivedtoken', onlyTrashed: true });
  assert.equal(trashHits.length, 1);
  assert.equal(trashHits[0].id, trashed.id);
  assert.equal(
    lib.command('note.search', { query: 'archivedtoken', exclude: ['secretword'], onlyTrashed: true }).length,
    0,
  );
  const shortTrashHits = lib.command('note.search', { query: '架构', onlyTrashed: true });
  assert.equal(shortTrashHits.length, 1);
  assert.ok(shortTrashHits[0].snippet.includes('架构'));
});

test('attachment manager reports references accurately and prunes only true orphan BLOBs', (t) => {
  const { lib } = fixture(t);
  const liveAtt = lib.command('attachment.add', {
    name: 'live.png',
    mime: 'image/png',
    data: Buffer.from('live-bytes-12345'),
  });
  const revOnlyAtt = lib.command('attachment.add', {
    name: 'rev.png',
    mime: 'image/png',
    data: Buffer.from('revision-bytes-67890'),
  });
  const orphanAtt = lib.command('attachment.add', {
    name: 'orphan.png',
    mime: 'image/png',
    data: Buffer.from('orphan-bytes-abcdef'),
  });

  const note = lib.command('note.create', {
    title: 'With images',
    body: `![live](${liveAtt.url}) ![rev](${revOnlyAtt.url})`,
  });
  // Update note so revOnlyAtt is now referenced ONLY inside revision history
  lib.command('note.update', { id: note.id, body: `![live](${liveAtt.url})` });

  const listed = lib.command('attachment.list');
  assert.equal(listed.totalCount, 3);
  assert.equal(listed.orphanCount, 1);
  assert.equal(listed.orphanBytes, Buffer.from('orphan-bytes-abcdef').length);

  const liveInfo = listed.items.find((a) => a.id === liveAtt.id);
  assert.equal(liveInfo.noteCount, 1);
  assert.equal(liveInfo.orphan, false);

  const revInfo = listed.items.find((a) => a.id === revOnlyAtt.id);
  assert.equal(revInfo.noteCount, 0);
  assert.equal(revInfo.referencedInRevisions, true);
  assert.equal(revInfo.orphan, false);

  const orphanInfo = listed.items.find((a) => a.id === orphanAtt.id);
  assert.equal(orphanInfo.orphan, true);

  const pruned = lib.command('attachment.pruneOrphans');
  assert.equal(pruned.deletedCount, 1);
  assert.equal(pruned.freedBytes, Buffer.from('orphan-bytes-abcdef').length);

  const after = lib.command('attachment.list');
  assert.equal(after.totalCount, 2);
  assert.equal(after.orphanCount, 0);
  assert.ok(lib.attachment(liveAtt.id));
  assert.ok(lib.attachment(revOnlyAtt.id));
  assert.equal(lib.attachment(orphanAtt.id), null);
});

test('clearing a saved note never removes its old body or its revisions', (t) => {
  const { lib } = fixture(t);
  const n = lib.command('note.create', { body: 'important' });
  lib.command('note.update', { id: n.id, body: '' });
  assert.equal(lib.command('note.discardEmpty', { id: n.id, draft: true }), false);
  assert.equal(lib.command('revision.list', { id: n.id })[0].snapshot.body, 'important');
});

test('search limits apply after scope and field predicates, including short tokens', (t) => {
  const { lib } = fixture(t);
  const make = (title, body) => lib.command('note.create', { title, body });
  const a = make('unique token', 'text'),
    b = make('b', 'x'.repeat(500) + 'unique token 接口');
  for (let i = 0; i < 301; i++) make('unique token', 'unique token');
  assert.deepEqual(
    lib
      .command('note.search', {
        terms: [{ field: 'body', value: 'unique token' }],
        ids: [a.id, b.id],
        limit: 1,
      })
      .map((h) => h.id),
    [b.id],
  );
  assert.deepEqual(
    lib.command('note.search', { query: 'unique 接口' }).map((h) => h.id),
    [b.id],
  );
  assert.equal(lib.command('note.search', { query: '%' }).length, 0);
  assert.equal(lib.command('note.search', { query: 'unique', limit: 300, offset: 300 }).length, 3);
});

test('editing display dates cannot bypass generation checks', (t) => {
  const { lib } = fixture(t);
  const a = lib.command('note.create', { body: 'a' });
  const b = lib.command('note.update', { id: a.id, body: 'b', updatedAt: a.updatedAt });
  assert.ok(b.version > a.version);
  assert.throws(
    () => lib.command('note.update', { id: a.id, expectedVersion: a.version, body: 'stale' }),
    /modified/,
  );
  assert.equal(lib.loadCatalog().notes[0].version, b.version);
});

test('unacknowledged edits survive a crash without overwriting the original', (t) => {
  const { lib } = fixture(t);
  const n = lib.command('note.create', { body: 'original' });
  lib.stageDraft('w1', n.id, { body: 'first' });
  lib.stageDraft('w1', n.id, { body: 'last' });
  const [copy] = lib.recoverDrafts();
  assert.equal(lib.command('note.get', { id: copy }).body, 'last');
  assert.equal(lib.command('note.get', { id: n.id }).body, 'original');
  assert.deepEqual(lib.recoverDrafts(), []);
});

test('task aggregation skips fences, preserves CRLF and checks stale writes', (t) => {
  const { lib } = fixture(t);
  const n = lib.command('note.create', { body: '~~~\r\n- [ ] skip\r\n~~~\r\n1. [ ] Ship @2026-12-12' });
  const tasks = lib.command('task.list');
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].due, '2026-12-12');
  const p = { ...tasks[0], expectedVersion: n.version, checked: true };
  assert.match(lib.command('task.toggle', p).body, /\r\n1\. \[x\] Ship/);
  assert.throws(() => lib.command('task.toggle', p));
});

test('daily notes keep a single task source even with a legacy template', (t) => {
  const { lib } = fixture(t);
  const a = lib.command('daily.open', { date: '2026-12-11' });
  lib.command('note.update', { id: a.id, body: '- [ ] pending\n- [x] done' });
  const b = lib.command('daily.open', { date: '2026-12-12' });
  assert.equal(lib.command('daily.open', { date: '2026-12-12' }).id, b.id);
  lib.command('prefs.set', { key: 'dailyTemplate', value: '## {{date}}\n{{tasks}}\nJournal' });
  lib.command('prefs.set', { key: 'carryTasks', value: true });
  const c = lib.command('daily.open', { date: '2026-12-13' });
  assert.doesNotMatch(b.body, /pending|done/);
  assert.equal(c.body, '## 2026-12-13\n\nJournal');
  const tasks = lib.command('task.list', { checked: false });
  assert.deepEqual(tasks.map(t => t.id), [a.id]);
  lib.command('task.toggle', { ...tasks[0], checked: true, expectedVersion: tasks[0].version });
  assert.equal(lib.command('task.list', { checked: false }).length, 0);
});

test('bulk undo refuses to overwrite newer content and rolls the whole batch back', (t) => {
  const { lib } = fixture(t);
  const a = lib.command('note.create', { body: 'first' }),
    b = lib.command('note.create', { body: 'second' });
  lib.command('note.update', { id: b.id, body: 'new' });
  assert.throws(() =>
    lib.command('note.apply', {
      notes: [a, b].map((n) => ({ id: n.id, body: 'undo', expectedVersion: n.version })),
    }),
  );
  assert.equal(lib.command('note.get', { id: a.id }).body, 'first');
});

test('Han pairs, phonetic initials, width normalization and updates are indexed', (t) => {
  const { lib } = fixture(t);
  const n = lib.command('note.create', { title: '技术方案', body: '这里有接口 ＡＢＣ' });
  for (const query of ['jsfa', 'jishufangan', '接口', 'abc'])
    assert.equal(lib.command('note.search', { query })[0]?.id, n.id, query);
  lib.command('note.update', { id: n.id, body: 'other' });
  assert.equal(lib.command('note.search', { query: '接口' }).length, 0);
});

test('smart notebook predicates inspect the entire stored document', (t) => {
  const { lib } = fixture(t);
  const n = lib.command('note.create', { body: '- [ ] todo [gone](t-note://note/missing)' });
  for (const value of ['tasks', 'broken', 'untagged', 'recent'])
    assert.equal(lib.command('note.search', { terms: [{ field: 'is', value }] })[0].id, n.id);
});

test('named history survives pruning and restoring a backup', (t) => {
  const { lib } = fixture(t);
  const { id } = lib.command('note.create', { title: 'v1', body: 'origin' });
  lib.command('note.update', { id, body: 'second' });
  const first = lib.command('revision.list', { id, summary: true })[0];
  assert.equal(first.snapshot, undefined);
  lib.command('revision.name', { id, revisionId: first.id, label: 'release' });
  for (let i = 0; i < 85; i++) lib.command('note.update', { id, body: String(i) });
  lib.restore(lib.dump());
  assert.equal(
    lib.command('revision.list', { id, summary: true }).find((r) => r.id === first.id).label,
    'release',
  );
  assert.equal(lib.command('revision.get', { id, revisionId: first.id }).body, 'origin');
});

test('backlink summaries locate the source without transferring the document', (t) => {
  const { lib } = fixture(t);
  const a = lib.command('note.create', { title: 'Target' });
  lib.command('note.create', {
    body: 'Top\n\nSee [target](t-note://note/' + a.id + ')\n' + 'x'.repeat(5000),
  });
  const [r] = lib.command('note.backlinks', { id: a.id, summary: true });
  assert.equal(r.line, 3);
  assert.equal(r.body, undefined);
  assert.ok(r.context.length <= 240);
});

test('passage references relocate on insertion and refuse an ambiguous edit', (t) => {
  const { lib } = fixture(t);
  const { id } = lib.command('note.create', { body: 'intro\nparagraph\nend' });
  const anchor = lib.command('reference.make', { id, anchor: 'L2' });
  lib.command('note.update', { id, body: 'more\nintro\nparagraph\nend' });
  assert.equal(lib.command('reference.resolve', { id, anchor }).anchor, 'L3-L3');
  lib.command('note.update', { id, body: 'intro\nparagraph\nparagraph' });
  assert.throws(() => lib.command('reference.resolve', { id, anchor }));
});

test('repair plans respect anchors, code fences and similarly prefixed note IDs', (t) => {
  const { lib } = fixture(t);
  const target = lib.command('note.create', { title: 'Renamed' });
  lib.command('note.create', {
    body: '[old](t-note://note/dead#intro)\n[keep](t-note://note/dead1)\n~~~\n[old](t-note://note/dead)\n~~~',
  });
  const [plan] = lib.command('links.plan', { id: target.id, oldId: 'dead' });
  assert.ok(plan.body.includes('[Renamed](t-note://note/' + target.id + '#intro)'));
  assert.ok(plan.body.includes('[keep](t-note://note/dead1)'));
  assert.ok(plan.body.includes('[old](t-note://note/dead)'));
});

test('health inspection reports duplicate notes and missing targets, rebuild keeps documents', (t) => {
  const { lib } = fixture(t);
  const n = lib.command('note.create', { body: '[missing](t-note://note/unknown)' });
  lib.command('note.duplicate', { id: n.id });
  const r = lib.command('library.health');
  assert.equal(r.duplicates.length, 1);
  assert.equal(r.broken.length, 2);
  const before = lib.dump();
  lib.command('library.reindex');
  assert.deepEqual(lib.dump(), before);
});

test('recovery applies ordered document deltas and drops them after a snapshot', (t) => {
  const { lib } = fixture(t);
  const { id } = lib.command('note.create', { body: 'base' });
  lib.stageDraft('a', id, { body: 'abc' });
  lib.stageDraft('a', id, {}, [
    [1, 2, '_'],
    [3, 3, '!'],
  ]);
  lib.stageDraft('a', id, {}, [[1, 1, 'Q']]);
  const [r] = lib.recoverDrafts();
  assert.equal(lib.command('note.get', { id: r }).body, 'aQ_c!');
  lib.stageDraft('a', id, { body: 'next' });
  lib.stageDraft('a', id, {}, [[0, 0, 'no']]);
  lib.stageDraft('a', id, { body: 'final' });
  assert.equal(lib.command('note.get', { id: lib.recoverDrafts()[0] }).body, 'final');
});

test('attachment pruning respects quick drafts and reusable templates', (t) => {
  const { lib } = fixture(t);
  const a = lib.command('attachment.add', { name: 'a.jpg', mime: 'image/jpeg', data: Buffer.from('a') });
  assert.equal(lib.command('attachment.pruneOrphans', { captureDraft: a.url }).deletedCount, 0);
  lib.command('prefs.set', { key: 'templates', value: [{ body: a.url }] });
  assert.equal(lib.command('attachment.list').orphanCount, 0);
});

test('large metadata snapshots exclude bodies and remain batchable', (t) => {
  const { lib } = fixture(t);
  const ids = lib.transaction(() =>
    Array.from({ length: 520 }, (_, i) => lib.command('note.create', { title: String(i) }).id),
  );
  const before = lib.noteMetadata(ids);
  assert.equal(before.length, 520);
  assert.equal(Object.hasOwn(before[0], 'body'), false);
  assert.equal(lib.command('note.getMany', { ids }).length, 520);
});

test('reviews remain visible after restore but cannot overwrite another local generation', (t) => {
  const { lib } = fixture(t);
  const n = lib.command('note.create', { body: 'A' });
  lib.command('note.update', { id: n.id, body: 'B' });
  lib.command('agent.record', { id: n.id, before: n, client: 'test', action: 'patch_note' });
  const copy = lib.dump();
  lib.restore(copy);
  const [review] = lib.command('agent.list');
  assert.ok(lib.command('agent.detail', review).stale);
  assert.throws(() => lib.command('agent.resolve', { id: review.id, reject: true }));
  assert.deepEqual(lib.dump(), copy);
});
