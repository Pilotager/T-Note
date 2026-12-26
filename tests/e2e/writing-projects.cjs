'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { launchTNote } = require('../helpers/electron.cjs');
const { openLibrary } = require('../../src/main/storage/library.cjs');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tnote-writing-'));
  const repo = path.join(dir, 'Example project');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src/cache.ts'), 'export const ttl = 12;\n');
  const git = (...args) => execFileSync('/usr/bin/git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  git('add', 'src/cache.ts');
  git(
    '-c',
    'user.name=Tester',
    '-c',
    'user.email=test@example.org',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'Initial cache',
  );
  const hash = git('rev-parse', '--short', 'HEAD');
  const lib = openLibrary(dir);
  const book = lib.command('book.create', { name: 'Travel planner' });
  lib.command('prefs.set', { key: 'language', value: 'en' });
  lib.command('prefs.set', { key: 'livePreview', value: true });
  lib.command('prefs.set', { key: 'showLineNumbers', value: true });
  const image =
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="48"><rect width="180" height="48" fill="#4584bd"/></svg>',
    );
  const body = [
    'Overview',
    '',
    '# Release plan',
    '## Milestones',
    '',
    '> [!TIP]',
    '> Keep **offline** support.',
    '',
    '| Task | Due |',
    '| --- | --- |',
    '| 文档校验 | Today |',
    '',
    '[Related](t-note://note/related)',
    '',
    '```ts filename="src/cache.ts" line=12-20',
    'export const ttl = 12;',
    '```',
    '',
    '![Example w:180](' + image + ')',
    '',
  ].join('\n');
  lib.command('note.create', {
    id: 'related',
    title: 'Cache policy',
    bookId: book.id,
    body: '## Offline sync\n- [ ] Run integration tests\n\n```ts filename="src/cache.ts"\nconst hit = readCache();\n```\n\n```decision\nStorage format?\n- [ ] SQLite\n- [ ] JSON\n```',
    updatedAt: 1,
  });
  lib.command('note.create', { id: 'plan', title: 'Release plan', bookId: book.id, body, updatedAt: 2 });
  lib.close();
  const app = await launchTNote(dir);
  try {
    await app.evaluate(({ dialog, shell, clipboard }, repo) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [repo] });
      shell.openExternal = async (url) => {
        globalThis.lastOpened = url;
      };
      clipboard.writeText = async (text) => {
        globalThis.lastCopied = text;
      };
    }, repo);
    const page = await app.firstWindow();
    page.setDefaultTimeout(5000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.log(e.message);
    });
    page.on('console', (m) => {
      if (m.type() === 'error') {
        console.log(m.text().slice(0, 180));
        errors.push(m.text().slice(0, 180));
      }
    });
    const cm = page.locator('.cm-content');
    const read = () => cm.evaluate((el) => el.cmTile.view.state.doc.toString());
    const view = (id) => page.locator('.ed-modes [data-view=' + id + ']').click();
    const btn = (name) => page.getByRole('button', { name, exact: true });
    async function shot(name) {
      if (process.env.T_NOTE_SCREENSHOTS)
        await page.screenshot({
          path: path.join(process.env.T_NOTE_SCREENSHOTS, name + '.png'),
          scale: 'css',
        });
    }
    await cm.waitFor();
    await page.waitForTimeout(250);
    await shot('editor');
    await cm.locator('.live-heading-1').waitFor();
    assert.equal(await cm.locator('.live-heading-1').innerText(), 'Release plan');
    assert.equal(await cm.locator('.live-tip').count(), 2);
    assert.ok((await cm.locator('.live-cell-space').count()) > 0);
    assert.equal(await read(), body);
    const cells = await cm.locator('.md-table').evaluateAll((rows) =>
      rows.map((el) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let count = 0,
          node;
        while ((node = walker.nextNode()))
          for (let i = 0; i < node.length; i++) {
            if (node.data[i] === '|' && ++count === 2) {
              const range = document.createRange();
              range.setStart(node, i);
              range.setEnd(node, i + 1);
              return range.getBoundingClientRect().left;
            }
          }
      }),
    );
    assert.equal(cells.length, 3);
    assert.ok(Math.max(...cells) - Math.min(...cells) < 1, 'Mixed-width cells must line up: ' + cells);
    assert.equal(await page.locator('.cm-lineNumbers .live-heading-1').count(), 1);
    await cm.locator('.live-heading-1').click();
    assert.equal(await cm.locator('.cm-activeLine').innerText(), '# Release plan');
    await cm.locator('.live-copy').click();
    assert.equal(await app.evaluate(() => globalThis.lastCopied), 'export const ttl = 12;');
    await cm.locator('[data-project-file]').click();
    await page.getByRole('dialog', { name: 'Git project…' }).waitFor();
    await page.getByLabel('Code editor').selectOption('cursor');
    await btn('Choose repository…').click();
    await page.getByRole('dialog',{name:'Git project…'}).waitFor({state:'detached'});
    await cm.locator('[data-project-file]').dispatchEvent('pointerover');
    await cm.locator('.local-commit').filter({ hasText: hash }).waitFor();
    await cm.locator('[data-project-file]').click();
    await app
      .evaluate(() => globalThis.lastOpened)
      .then((url) => assert.match(url, /^cursor:\/\/file\/.*Example%20project\/src\/cache.ts:12:1$/));
    const img = page.locator('.ed-inline-img');
    await img.hover();
    const handle = await page.locator('.live-resize').boundingBox();
    await page.mouse.move(handle.x + 6, handle.y + 14);
    await page.mouse.down();
    await page.mouse.move(handle.x + 46, handle.y + 14, { steps: 4 });
    await page.mouse.up();
    assert.match(await read(), /Example w:220/);
    await cm.focus();
    await page.keyboard.press('Meta+z');
    assert.equal(await read(), body);
    await view('split');
    await page.locator('.ed-preview [data-project-file]').dispatchEvent('pointerover');
    await page.locator('.ed-preview .local-commit').filter({ hasText: hash }).waitFor();
    await view('edit');
    await btn('Toggle Inspector').click();
    const links = page.locator('.ed-inspector-link').filter({ hasText: 'Cache policy' });
    await links.first().waitFor();
    await page.waitForFunction(async ()=>(await window.fold.command('note.suggest',{id:'plan'})).some(x=>x.id==='related'));
    assert.equal(await links.count(),1);
    assert.equal(await page.locator('.ed-suggestions button').filter({hasText:'Cache policy'}).count(),0);
    await shot('related');
    await btn('Toggle Inspector').click();
    await cm.locator('.live-link').click();
    await page.waitForFunction(() => document.querySelector('.ed-title')?.value === 'Cache policy');
    await page.keyboard.press('Meta+k');
    const search = page.getByLabel('Telescope search');
    await page.locator('.picker-items').getByText('Recent Notes',{exact:true}).waitFor();
    assert.equal(await page.locator('.picker-items button').count(),2);
    assert.equal(await page.locator('.discovery-filters button').count(),4);
    for (const [query, label] of [
      ['文档校验', '文档校验'],
      ['p 文档校验', '文档校验'],
      ['f cache.ts', 'src/cache.ts'],
      ['s Offline', 'Offline sync'],
      ['a integration', 'Run integration tests'],
      ['d storage', 'Storage format?'],
      ['c ttl', 'export const ttl'],
    ]) {
      await search.fill(query);
      await page.locator('.picker-items button').filter({ hasText: label }).first().waitFor();
      await page.locator('.discovery-snippet .target').waitFor();
    }
    await shot('search');
    assert.equal(
      await page
        .locator('.discovery-snippet .target')
        .innerText()
        .then((t) => t.includes('ttl')),
      true,
    );
    await search.press('Meta+Enter');
    await page.waitForFunction(() => document.querySelector('.ed-title')?.value === 'Release plan');
    await page.waitForFunction(() => {
      const state = document.querySelector('.cm-content').cmTile.view.state;
      return state.doc.lineAt(state.selection.main.head).number === 16;
    });
    assert.equal(await page.locator('.editor-tab').count(), 2);
    assert.deepEqual(errors, []);
    console.log(
      'PASS live Markdown, image resizing, linked repository, local recommendations, Telescope scopes, preview and new tab',
    );
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
