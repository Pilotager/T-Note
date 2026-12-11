const { launchTNote } = require('../helpers/electron.cjs');
const { checkSidebarMotion } = require('../helpers/sidebar-motion.cjs');
const { checkWindowDragRegions } = require('../helpers/window-drag-regions.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-smoke-'));
require('../helpers/english-profile.cjs')(dir);
const output = path.join(dir, 'exports');
fs.mkdirSync(output);
const errors = [];
let session, page;
async function launch() {
  session = await launchTNote(dir, { timeout: 22000 });
  page = await session.firstWindow();
  page.setDefaultTimeout(4500);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 1100));
  });
  await page.locator('.ed-title').waitFor();
}
async function menu(label) {
  await session.evaluate(({ Menu }, label) => {
    function find(items) {
      for (const x of items) {
        if (x.label === label) return x;
        const child = x.submenu && find(x.submenu.items);
        if (child) return child;
      }
    }
    const item = find(Menu.getApplicationMenu().items);
    if (!item) throw Error('Missing menu: ' + label);
    item.click();
  }, label);
}
async function state() {
  return page.evaluate(() => window.fold.load());
}
async function flush() {
  await page.evaluate(() => window.fold.system('flush'));
}
async function main() {
  await launch();
  assert.equal(await page.locator('.note-row').count(), 3);
  await checkSidebarMotion(page);
  await checkWindowDragRegions(page);
  await page.getByRole('button', { name: 'New Notebook', exact: true }).click();
  await page.getByLabel('Notebook name').fill('验收项目');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.scope-title')?.textContent === '验收项目');
  // Clicking New Note shows a clean empty draft row without persisting an empty note until the user types.
  await page.getByRole('button', { name: 'New Note', exact: true }).click();
  await page.locator('.ed-title').waitFor();
  await page.getByRole('button', { name: 'New Note', exact: true }).click();
  assert.equal((await state()).notes.length, 3);
  assert.equal(await page.locator('.note-row[data-draft="true"]').count(), 1);
  const draftText = await page.locator('.note-row[data-draft="true"]').innerText();
  assert.doesNotMatch(draftText, /Untitled|No content/);
  await page.locator('.railitem').filter({ hasText: 'All Notes' }).click();
  assert.equal((await state()).notes.length, 3);
  await page.locator('.railitem').filter({ hasText: '验收项目' }).click();
  assert.equal(await page.locator('.note-row').count(), 0);
  // Creating a note then clearing its title and leaving automatically discards the blank shell.
  await page.getByRole('button', { name: 'New Note', exact: true }).click();
  await page.locator('.ed-title').fill('临时标题');
  await page.waitForFunction(
    async () => (await window.fold.load()).notes.some((n) => n.title === '临时标题'),
  );
  await page.locator('.ed-title').fill('');
  await page.locator('.railitem').filter({ hasText: 'All Notes' }).click();
  await page.waitForFunction(async () => (await window.fold.load()).notes.length === 3);
  await page.locator('.railitem').filter({ hasText: '验收项目' }).click();
  assert.equal(await page.locator('.note-row').count(), 0);
  await page.getByRole('button', { name: 'New Note', exact: true }).click();
  await page.locator('.ed-title').fill('跨窗口验收');
  const body = '## 任务\n\n- [ ] 测试恢复\n\n```js\nconsole.log(42)\n```\n\n## 结果\n\n全文搜索回归';
  await page.locator('.cm-content[contenteditable=true]').fill(body);
  await page.waitForFunction(
    async () => (await window.fold.load()).notes.some((n) => n.title === '跨窗口验收'),
  );
  await flush();
  const saved = (await state()).notes.find((n) => n.title === '跨窗口验收');
  assert.ok(saved?.body.includes('全文搜索回归'));
  await page.getByRole('button', { name: 'Side-by-side', exact: true }).click();
  await page.locator('.fold-editor input[type=checkbox]').first().check();
  await flush();
  assert.ok((await state()).notes.find((n) => n.id === saved.id).body.includes('[x]'));
  await menu('Search All Notes…');
  await page.locator('#note-search').fill('body:"全文搜索回归"');
  await page.waitForFunction(() => document.querySelectorAll('.note-row').length === 1);
  await page.locator('.note-row').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin to Top' }).click();
  await page.waitForFunction(() => !!document.querySelector('.pin-strip'));
  await page.locator('.note-row').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Set Status…' }).click();
  await page.getByRole('button', { name: 'Completed', exact: true }).last().click();
  await page.waitForFunction(
    async (id) => (await window.fold.load()).notes.find((n) => n.id === id).status === 'completed',
    saved.id,
  );
  const pdf = path.join(output, '验收.pdf');
  await session.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, pdf);
  await page.evaluate((id) => window.fold.file('pdf', { id }), saved.id);
  assert.equal(fs.readFileSync(pdf).subarray(0, 4).toString(), '%PDF');
  await menu('Revision History…');
  await page.getByRole('dialog', { name: 'Revision History' }).waitFor();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await menu('Toggle Telescope…');
  await page.getByLabel('Telescope search').fill('> Toggle Preview');
  await page.getByLabel('Telescope search').press('Enter');
  await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
  await menu('Preferences…');
  const prefs = await session
    .waitForEvent('window', { predicate: (p) => p !== page, timeout: 1000 })
    .catch(() => session.windows().find((w) => w !== page));
  await prefs.getByRole('button', { name: 'Themes', exact: true }).click();
  await prefs.getByRole('button', { name: 'Light', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.theme-light'));
  await prefs.getByRole('button', { name: 'Kanagawa Wave', exact: true }).click();
  await prefs.close();
  // Script native pickers only inside this isolated profile.
  await session.evaluate(({ dialog }, out) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [out] });
  }, output);
  await menu('Selected Note(s)…');
  await page.getByRole('button', { name: 'Markdown (.md)' }).click();
  await page.getByRole('status').filter({ hasText: 'Notes exported' }).waitFor();
  assert.ok(fs.readdirSync(output, { recursive: true }).some((p) => p.endsWith('.md')));
  await page.locator('#note-search').fill('');
  await menu('Move to Trash');
  await page.waitForFunction(
    async (id) => (await window.fold.load()).notes.find((n) => n.id === id).trashed,
    saved.id,
  );
  await page.locator('.railitem').filter({ hasText: 'Trash' }).click();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await page.waitForFunction(
    async (id) => !(await window.fold.load()).notes.find((n) => n.id === id).trashed,
    saved.id,
  );
  // A second window edits the same base revision. Both versions must survive.
  await page.evaluate((id) => window.fold.system('newWindow', { id }), saved.id);
  const second = await session
    .waitForEvent('window', { predicate: (p) => p !== page, timeout: 1000 })
    .catch(() => session.windows().find((w) => w !== page));
  await second.locator('.ed-title').waitFor();
  await second.waitForFunction(() => document.querySelector('.ed-title')?.value === '跨窗口验收');
  // Simulate a single renderer receiving its acknowledgments late. All three writes are its own.
  await page.evaluate(async (id) => {
    const before = await window.fold.load(),
      base = before.notes.find((n) => n.id === id).updatedAt;
    async function edit(text, version, token) {
      window.fold.edit(id, { body: text }, version, token);
      await window.fold.system('flush');
      return (await window.fold.load()).notes.find((n) => n.id === id);
    }
    const first = await edit('first', base, 99890);
    await edit('second', base, 99891);
    const third = await edit('third', first.updatedAt, 99892);
    if (third.body !== 'third' || (await window.fold.load()).notes.length !== before.notes.length)
      throw Error('A delayed own acknowledgment created a spurious conflict');
  }, saved.id);
  const originalVersion = (await state()).notes.find((n) => n.id === saved.id).updatedAt;
  await page.evaluate(({ id, v }) => window.fold.edit(id, { body: '独立窗口甲' }, v, 99900), {
    id: saved.id,
    v: originalVersion,
  });
  await second.evaluate(({ id, v }) => window.fold.edit(id, { body: '独立窗口乙' }, v, 99901), {
    id: saved.id,
    v: originalVersion,
  });
  await flush();
  const result = await state();
  for (const body of ['独立窗口甲', '独立窗口乙']) assert.ok(result.notes.some((n) => n.body === body));
  await second.close();
  // Closing the last window on macOS keeps the app running in the Dock until explicit quit.
  await page.close();
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(await session.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 0);
  const reopened = session.waitForEvent('window');
  await session.evaluate(({ app }) => app.emit('activate'));
  page = await reopened;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.locator('.ed-title').waitFor();
  await session.close();
  session = null;
  await launch();
  assert.ok((await state()).notes.some((n) => n.id === saved.id && n.pinned && n.status === 'completed'));
  assert.deepEqual(errors, []);
  console.log(
    'PASS: native windows and menus, notebooks, editor, split view, tasks, search, pins, statuses, revisions, preferences, export, trash, multi-window conflicts and relaunch.',
  );
}
main()
  .catch(async (e) => {
    console.error(e);
    if (page && !page.isClosed()) {
      console.error((await page.locator('body').innerText()).slice(-2100));
      await page.screenshot({ path: path.join(os.tmpdir(), 't-note-last-failed.png') });
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    if (session) await session.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  });
