'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { openLibrary } = require('../../src/main/storage/library.cjs');
const { createProjects } = require('../../src/main/services/projects.cjs');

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
