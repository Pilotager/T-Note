'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { openLibrary } = require('../../src/main/storage/library.cjs');
const { mergeBodyLines, mergeNoteThreeWay } = require('../../src/main/storage/three-way-merge.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-whole-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const lib = openLibrary(path.join(root, 'profile'));
  t.after(() => lib.close());
  return { root, lib };
}

test('SQLite FTS5 trigram search, backlink index, and lightweight catalog', (t) => {
  const { lib } = fixture(t);
  const tag = lib.command('tag.create', { name: '架构优化' });
  const target = lib.command('note.create', {
    title: '意向跟进页重构',
    body: '- [x] 完成三方合并\n- [ ] 接入全文索引\n\n支持 SQLite FTS5 中文三元组检索',
    tagIds: [tag.id],
  });
  const referrer = lib.command('note.create', {
    title: '周报汇总',
    body: '详见 [重构方案](t-note://note/' + target.id + '#plan)',
  });

  const zhHits = lib.command('note.search', { query: '三元组' });
  assert.equal(zhHits.length, 1);
  assert.equal(zhHits[0].id, target.id);

  const enHits = lib.command('note.search', { query: 'FTS5' });
  assert.equal(enHits.length, 1);
  assert.equal(enHits[0].id, target.id);

  const shortHits = lib.command('note.search', { query: '周报' });
  assert.equal(shortHits.length, 1);
  assert.equal(shortHits[0].id, referrer.id);

  const backlinks = lib.command('note.backlinks', { id: target.id });
  assert.deepEqual(
    backlinks.map((n) => n.id),
    [referrer.id],
  );

  // Removing link updates note_links index immediately
  lib.command('note.update', { id: referrer.id, body: '不再引用' });
  assert.deepEqual(lib.command('note.backlinks', { id: target.id }), []);

  const catalog = lib.loadCatalog();
  const entry = catalog.notes.find((n) => n.id === target.id);
  assert.equal(entry.body, undefined);
  assert.equal(entry.numOfTasks, 2);
  assert.equal(entry.numOfCheckedTasks, 1);
  assert.ok(entry.excerpt.includes('完成三方合并'));
});

test('three-way merge combines non-overlapping edits and flags overlapping conflicts', () => {
  const baseBody = ['line 1', 'line 2', 'line 3', 'line 4', 'line 5'].join('\n');
  const mineBody = ['line 1 edited', 'line 2', 'line 3', 'line 4', 'line 5'].join('\n');
  const theirsBody = ['line 1', 'line 2', 'line 3', 'line 4', 'line 5 updated'].join('\n');

  const merged = mergeBodyLines(baseBody, mineBody, theirsBody);
  assert.equal(merged.conflict, false);
  assert.equal(merged.body, ['line 1 edited', 'line 2', 'line 3', 'line 4', 'line 5 updated'].join('\n'));

  const overlapping = mergeBodyLines('same line', 'mine change', 'their change');
  assert.equal(overlapping.conflict, true);

  const noteMerge = mergeNoteThreeWay({
    base: { title: 'Doc', body: baseBody, bookId: 'inbox', status: 'none', pinned: false, trashed: false, tagIds: ['a', 'b'] },
    mine: { title: 'Doc v2', body: mineBody, bookId: 'inbox', status: 'none', pinned: false, trashed: false, tagIds: ['a', 'c'] },
    theirs: { title: 'Doc', body: theirsBody, bookId: 'inbox', status: 'active', pinned: true, trashed: false, tagIds: ['a', 'b', 'd'] },
  });
  assert.equal(noteMerge.resolved, true);
  assert.equal(noteMerge.note.title, 'Doc v2');
  assert.equal(noteMerge.note.status, 'active');
  assert.equal(noteMerge.note.pinned, true);
  assert.deepEqual(noteMerge.note.tagIds.sort(), ['a', 'c', 'd']);
});

test('HTML-to-Markdown paste converter handles rich markup and strips scripts', async () => {
  const { hasRichHtml, convertHtmlToMarkdown } = await import(
    pathToFileURL(path.resolve(__dirname, '../../src/renderer/features/editor/html-paste.js')).href
  );
  assert.equal(hasRichHtml('<div>plain wrapper</div>'), false);
  assert.equal(hasRichHtml('<p>Hello <strong>world</strong></p>'), true);

  const md = convertHtmlToMarkdown(
    '<h2>Summary</h2><script>alert(1)</script><p>Read <a href="https://example.com">docs</a> &amp; <strong>ship</strong>.</p><ul><li>One</li><li>Two</li></ul>',
  );
  assert.ok(md.includes('## Summary'));
  assert.ok(md.includes('[docs](https://example.com)'));
  assert.ok(md.includes('**ship**'));
  assert.ok(!md.includes('alert(1)'));
});
