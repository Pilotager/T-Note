'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { openLibrary } = require('../../src/main/storage/library.cjs');
const { createProjects } = require('../../src/main/services/projects.cjs');
const { createSearch } = require('../../src/main/ipc/search.cjs');

function fixture(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tnote-discovery-')));
  const lib = openLibrary(dir);
  t.after(() => {
    lib.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, lib };
}

test('project bindings inherit locally, encode editor links and reject paths outside the selected worktree', async (t) => {
  const { dir, lib } = fixture(t);
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  const filename = '中文 #1.ts';
  fs.writeFileSync(path.join(repo, filename), 'alpha');
  fs.writeFileSync(path.join(dir, 'outside.txt'), 'other');
  fs.symlinkSync(path.join(dir, 'outside.txt'), path.join(repo, 'external.ts'));
  const parent = lib.command('book.create', { name: 'Project' });
  const child = lib.command('book.create', { parentId: parent.id, name: 'Design' });
  let opened = '';
  const config = {
    userDir: dir,
    library: lib,
    chooseDirectory: async () => repo,
    onChanged: () => {},
    shell: {
      openExternal: async (url) => {
        opened = url;
      },
    },
  };
  const bind = createProjects(config);
  const p = { bookId: parent.id, editor: 'vscode' };
  const open = { bookId: child.id, filename, line: 21 };
  await assert.rejects(bind('project.link', { ...p, editor: 'untrusted' }), /editor/);
  await bind('project.link', p);
  assert.equal(await bind('project.commit', open), null);
  const reload = createProjects(config);
  await reload('project.open', open);
  assert.equal(opened, 'vscode://file' + repo + '/' + encodeURIComponent(filename) + ':21:1');
  assert.ok(!JSON.stringify(lib.load()).includes(repo));
  for (const unsafe of [
    '../outside.txt',
    'external.ts',
    '/tmp/anything',
    '.git/config',
    'foo:123',
    'bad\0file',
  ])
    await assert.rejects(bind('project.open', { ...open, filename: unsafe }));
  await assert.rejects(reload('project.open', { ...open, line: -5 }));
  await reload('project.unlink', p);
  await assert.rejects(reload('project.open', open), /repository/);
});

test('structural search uses the right lines, handles quoted filenames and ignores Markdown examples and trash', (t) => {
  const { lib } = fixture(t);
  const note = lib.command('note.create', {
    title: '工程',
    body: [
      '## 缓存策略',
      '- [ ] 测试缓存',
      '```ts filename="src/api cache.ts"',
      '// readCache()',
      '- [ ] fake',
      '## fake',
      '```',
      '```decision',
      '缓存位置？',
      '- [ ] 磁盘',
      '- [ ] 内存',
      '```',
      '```decision',
      '不再提示？',
      '- [x] 是',
      '- [ ] 否',
      '```',
      '查看 `src/other.ts`',
      '![x](data:image/png;base64,abcd)',
    ].join('\r\n'),
  });
  const search = (source, query = '') => lib.command('note.discover', { source, query });
  assert.deepEqual(
    search('f').map((x) => x.label),
    ['src/api cache.ts', 'src/other.ts'],
  );
  assert.equal(search('c', 'readCache()')[0].line, 4);
  assert.equal(search('f', 'api cache.ts')[0].line, 3);
  assert.deepEqual(
    search('a').map((x) => x.line),
    [2],
  );
  assert.deepEqual(
    search('s').map((x) => x.line),
    [1],
  );
  assert.deepEqual(
    search('d').map((x) => x.line),
    [8],
  );
  assert.equal(search('', '缓存').length, 3);
  const prose = lib.command('note.create', { title: '随笔', body: '开头\r\n普通段落里的缓存失效\r\n末尾' });
  for (const source of ['', 'p']) {
    assert.deepEqual(
      search(source, '缓存失效').map((hit) => [hit.noteId, hit.line]),
      [[prose.id, 2]],
    );
    assert.equal(search(source, '缓存策略').length, 1);
  }
  lib.command('note.trash', { id: prose.id });
  assert.equal(search('', '缓存失效').length, 0);
  assert.equal(search('c', '磁盘').length, 0);
  assert.equal(search('s', '缓存策略')[0].label, '缓存策略');
  assert.equal(search('a', '" OR :').length, 0);
  const preview = lib.command('note.peek', { id: note.id, line: 4 });
  assert.equal(preview.lines[3].type, 'code');
  assert.equal(preview.tasks, 1);
  assert.ok(!JSON.stringify(preview).includes('base64'));
  lib.command('note.trash', { id: note.id });
  assert.equal(lib.command('note.peek', { id: note.id }), null);
  assert.equal(search('s').length, 0);
});

test('related notes use links, shared files, tags and Chinese text, invalidating on edits', (t) => {
  const { lib } = fixture(t);
  const tag = lib.command('tag.create', { name: 'travel' });
  const create = (id, body, tagIds = []) => lib.command('note.create', { id, body, tagIds });
  create('a', '离线缓存管理\n\n```ts file=lib/refresh.ts\nabc\n```', [tag.id]);
  create('b', '比价记录', [tag.id]);
  create('c', '[参考](t-note://note/a)');
  create('d', 'Reference `lib/refresh.ts`');
  create('e', '离线缓存优化');
  create('x', '烹饪技巧');
  const suggestions = () => lib.command('note.suggest', { id: 'a', projectBooks: ['inbox'] });
  const results = suggestions();
  for (const [id, why] of [
    ['b', 'tag'],
    ['c', 'incoming'],
    ['d', 'file'],
    ['e', 'topic'],
  ])
    assert.ok(
      results.find((r) => r.id === id)?.reasons.some(([key]) => key === why),
      id + ' missing ' + why,
    );
  assert.ok(!results.some((r) => ['a', 'x'].includes(r.id)));
  lib.command('note.update', { id: 'd', body: 'other' });
  lib.command('note.trash', { id: 'b' });
  assert.ok(!suggestions().some((r) => ['d', 'b'].includes(r.id)));
});

test('search worker keeps project-first results separate from preview requests', async (t) => {
  const { dir, lib } = fixture(t);
  const book = lib.command('book.create', { name: 'Team' });
  const note = lib.command('note.create', { title: 'Team note', bookId: book.id, body: '# Plan' });
  lib.command('note.create', { body: '# Plan' });
  const search = createSearch(dir, lib);
  const query = { source: 's', query: 'Plan', projectBooks: [book.id] };
  const [hits, peek] = await Promise.all([
    search(1, query, 'note.discover'),
    search(1, { id: note.id }, 'note.peek'),
  ]);
  assert.equal(hits[0].noteId, note.id);
  assert.equal(peek.title, 'Team note');
  lib.command('note.update', { id: note.id, body: '# Changed' });
  assert.equal((await search(1, query, 'note.discover')).length, 1);
});
