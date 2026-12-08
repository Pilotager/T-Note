const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { launchTNote } = require('../helpers/electron.cjs');
const { resolveLanguage } = require('../../src/shared/locale.cjs');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-language-'));
let app, main;
const errors = [];
async function launch() {
  app = await launchTNote(directory);
  main = await app.firstWindow();
  main.on('pageerror', (e) => errors.push(e.message));
  await main.locator('.ed-title').waitFor();
}
async function waitLanguage(win, lang) {
  await win.waitForFunction((l) => document.documentElement.lang === l, lang, { timeout: 5000 });
}
async function preferences() {
  let result = app.windows().find((w) => w !== main && w.url().includes('#preferences'));
  if (result) return result;
  const opened = app.waitForEvent('window', { predicate: (p) => p !== main });
  await main.locator('.rail-top button').click();
  result = await opened;
  result.on('pageerror', (e) => errors.push(e.message));
  return result;
}
async function mainFlow() {
  await launch();
  const expected = resolveLanguage(
    'system',
    await app.evaluate(({ app }) => app.getPreferredSystemLanguages()),
  );
  await waitLanguage(main, expected);
  const state = await main.evaluate(async () => {
    const b = await window.fold.command('book.create', { name: 'General' }),
      tag = await window.fold.command('tag.create', { name: 'Trash' }),
      n = await window.fold.command('note.create', {
        title: 'Save',
        body: '## General\n\nEnglish 与中文 {{name}}',
        bookId: b.id,
        tagIds: [tag.id],
      });
    return { id: n.id, b: b.id, tag: tag.id };
  });
  await main.reload();
  await main.locator('[data-note-id="' + state.id + '"]').click();
  const pref = await preferences();
  const choose = pref.locator('select').filter({ has: pref.locator('option[value="zh-CN"]') });
  await choose.selectOption('en');
  await waitLanguage(main, 'en');
  await waitLanguage(pref, 'en');
  assert.equal(
    await main
      .locator('[data-scope="all"]')
      .innerText()
      .then((x) => x.includes('All Notes')),
    true,
  );
  const opened = app.waitForEvent('window', { predicate: (p) => p !== main && p !== pref });
  await main.evaluate((id) => window.fold.system('newWindow', { id }), state.id);
  const second = await opened;
  await second.locator('.ed-title').waitFor();
  await pref.bringToFront();
  await choose.selectOption('zh-CN');
  await Promise.all([main, second, pref].map((w) => waitLanguage(w, 'zh-CN')));
  await main.getByRole('button', { name: '新建笔记', exact: true }).first().waitFor();
  await pref.getByRole('button', { name: '快捷键', exact: true }).click();
  await pref.getByRole('textbox', { name: '搜索快捷键' }).fill('新建笔记');
  assert.ok((await pref.locator('.fp-key-row').count()) >= 1);
  const menu = await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().items.map((i) => [i.label, i.submenu?.items.map((x) => x.label)]),
  );
  assert.ok(menu.some(([name, items]) => name === '文件' && items.includes('新建笔记')));
  assert.equal(
    await main.locator('.railitem[data-scope="book:' + state.b + '"] span').textContent(),
    'General',
  );
  assert.ok(
    (await main.locator('.railitem[data-scope="tag:' + state.tag + '"]').innerText()).includes('Trash'),
  );
  assert.equal(await main.locator('.ed-title').inputValue(), 'Save');
  await main.bringToFront();
  await main.locator('.ed-modes [data-view=split]').click();
  await main.getByRole('textbox', { name: 'Markdown 编辑器' }).waitFor();
  await main.locator('.cm-content').focus();
  await main.keyboard.press('Meta+f');
  await main.locator('.cm-search input[name=search][placeholder="查找"]').waitFor();
  const before = await main.evaluate(
    async (id) => (await window.fold.load()).notes.find((n) => n.id === id),
    state.id,
  );
  await pref.getByRole('button', { name: '通用', exact: true }).click();
  await choose.selectOption('en');
  await waitLanguage(main, 'en');
  await main.locator('.cm-search input[name=search][placeholder="Find"]').waitFor();
  assert.equal(await main.locator('.ed-title').inputValue(), 'Save');
  const after = await main.evaluate(
    async (id) => (await window.fold.load()).notes.find((n) => n.id === id),
    state.id,
  );
  assert.deepEqual(after, before);
  await choose.selectOption('zh-CN');
  await waitLanguage(second, 'zh-CN');
  await pref.close();
  await second.close();
  await app.close();
  app = null;
  await launch();
  await waitLanguage(main, 'zh-CN');
  const restored = await main.evaluate(async (id) => {
    const db = await window.fold.load();
    return [db.prefs.language, db.notes.find((n) => n.id === id).body];
  }, state.id);
  assert.deepEqual(restored, ['zh-CN', '## General\n\nEnglish 与中文 {{name}}']);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: system locale, live Chinese/English switch in multiple windows, native menus, editor/search, command translations, preserved note data and relaunch.',
  );
}
mainFlow()
  .catch(async (e) => {
    console.error(e);
    if (main && !main.isClosed()) console.error((await main.locator('body').innerText()).slice(0, 500));
    process.exitCode = 1;
  })
  .finally(async () => {
    await app?.close().catch(() => {});
    fs.rmSync(directory, { recursive: true, force: true });
  });
