'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { openLibrary } = require('../../src/main/storage/library.cjs');
const { importJsonBackup } = require('../../src/main/exchange/import-json-backup.cjs');

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-json-import-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const lib = openLibrary(path.join(temp, 'profile'));
  t.after(() => lib.close());
  const dir = path.join(temp, 'backup'),
    data = path.join(dir, 'data');
  for (const kind of ['book', 'tag', 'file', 'note'])
    fs.mkdirSync(path.join(data, kind), { recursive: true });
  function write(kind, filename, obj) {
    fs.writeFileSync(
      path.join(data, kind, filename + '.json'),
      typeof obj === 'string' ? obj : JSON.stringify(obj),
    );
  }
  return { lib, dir, data, write };
}
test('JSON backup import preserves hierarchy, metadata, images, anchored cross-links, trash and custom templates', (t) => {
  const { lib, dir, data, write } = fixture(t);
  write('book', 'a', { _id: 'book:child', name: 'Client', parentBookId: 'book:parent', order: 2 });
  write('book', 'b', { _id: 'book:parent', name: 'Project', order: 1 });
  write('tag', 'q', { _id: 'tag:bug', name: 'Bug', color: 'violet' });
  const bytes = Buffer.from('test image payload');
  write('file', 'pic', {
    _id: 'file:img',
    name: 'screen.png',
    contentType: 'image/png',
    contentLength: bytes.length,
    _attachments: {
      index: {
        content_type: 'image/png',
        data: bytes.toString('base64'),
        digest: 'md5-' + crypto.createHash('md5').update(bytes).digest('base64'),
      },
    },
  });
  const note = {
    doctype: 'markdown',
    createdAt: 1660744411111,
    updatedAt: 1660811111111,
    bookId: 'book:child',
    title: 'Task',
    body: '',
    tags: ['tag:bug'],
    status: 'onHold',
    pinned: true,
  };
  write('note', 'a', {
    ...note,
    _id: 'note:alpha',
    body: '[Next](backup-app://note/beta#L3-L4)\n\n![Shot](backup-app://file:img)\n\nReference [note][x]\n\n[x]: backup-app://note:beta\n\n`[Keep](backup-app://note:beta)`',
  });
  write('note', 'b', { ...note, _id: 'note:beta', title: 'Next' });
  write('note', 'c', { ...note, _id: 'note:trash', title: 'Deleted task', bookId: 'trash' });
  write('note', 'd', { ...note, _id: 'note:t', title: 'Daily', bookId: 'template' });
  write('', 'config', { _id: 'config', version: '6.4' });
  write('note', 'bad', '{not json}');
  const result = importJsonBackup(lib, dir);
  assert.deepEqual(
    [
      result.books,
      result.tags,
      result.notes,
      result.templates,
      result.attachments,
      result.duplicates,
      result.skipped,
    ],
    [2, 1, 3, 1, 1, 0, 2],
  );
  const s = lib.load(),
    a = s.notes.find((n) => n.title === 'Task'),
    b = s.notes.find((n) => n.title === 'Next'),
    book = s.books.find((b) => b.name === 'Client');
  assert.equal(book.parentId, s.books.find((b) => b.name === 'Project').id);
  assert.equal(a.bookId, book.id);
  assert.equal(a.createdAt, note.createdAt);
  assert.equal(a.updatedAt, note.updatedAt);
  assert.equal(a.status, 'onHold');
  assert.equal(a.pinned, true);
  assert.deepEqual(a.tagIds, [s.tags[0].id]);
  assert.equal(s.tags[0].color, '#6435c9');
  assert.ok(a.body.includes('t-note://note/' + b.id + '#L3-L4'));
  assert.ok(a.body.includes('[x]: t-note://note/' + b.id));
  assert.ok(a.body.includes('`[Keep](backup-app://note:beta)`'));
  const asset = a.body.match(/t-note-asset:\/\/file\/([a-f0-9]{64})/)[1];
  assert.deepEqual(lib.attachment(asset).data, bytes);
  assert.equal(s.notes.find((n) => n.title === 'Deleted task').trashed, true);
  assert.equal(s.prefs.templates[0].category, 'Custom');
  assert.deepEqual(s.prefs.templates[0].tags, ['Bug']);
  lib.command('note.update', { id: a.id, title: 'My personal edits' });
  const again = importJsonBackup(lib, data);
  assert.deepEqual(
    [again.notes, again.books, again.tags, again.attachments, again.templates, again.duplicates],
    [0, 0, 0, 0, 0, 8],
  );
  assert.equal(lib.load().notes.find((n) => n.id === a.id).title, 'My personal edits');
});
test('cycle, missing file bytes and unresolved references are reported, unknowns do not destroy local content', (t) => {
  const { lib, write, dir } = fixture(t);
  write('book', 'a', { _id: 'book:a', name: 'Loop', parentBookId: 'book:b' });
  write('book', 'b', { _id: 'book:b', name: 'Loop 2', parentBookId: 'book:a' });
  write('file', 'n', {
    _id: 'file:stub',
    name: 'stub.png',
    contentType: 'image/png',
    _attachments: { index: { stub: true } },
  });
  write('note', 'n', {
    _id: 'note:orphan',
    bookId: 'book:a',
    title: 'Keep text',
    body: '![missing](backup-app://file:stub)',
    tags: ['tag:lost'],
  });
  write('note', 'x', { _id: 'note:cipher', bookId: 'book:a', title: 'cipher', body: { ciphertext: 'x' } });
  const result = importJsonBackup(lib, dir);
  assert.equal(result.notes, 1);
  assert.equal(result.books, 0);
  assert.equal(result.attachments, 0);
  assert.equal(result.skipped, 4);
  assert.ok(result.unresolved >= 3);
  assert.equal(lib.load().notes[0].body, '![missing](backup-app://file:stub)');
  assert.equal(lib.load().notes[0].bookId, 'inbox');
});
test('an unexpected failure while appending leaves the entire existing library unchanged', (t) => {
  const { lib, write, dir } = fixture(t);
  lib.command('note.create', { title: 'Pre-existing' });
  write('book', 'b', { _id: 'book:b', name: 'New' });
  write('note', 'a', { _id: 'note:a', bookId: 'book:b', title: 'A', body: 'body A' });
  const before = lib.dump();
  const failing = {
    ...lib,
    insertImportedNote() {
      throw new Error('Simulated full disk');
    },
  };
  assert.throws(() => importJsonBackup(failing, dir), /Simulated full disk/);
  assert.deepEqual(lib.dump(), before);
});
