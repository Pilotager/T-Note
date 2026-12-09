const { launchTNote } = require('../helpers/electron.cjs');
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-mac-keys-'));
require('../helpers/english-profile.cjs')(dir);
let app, page;
const errors = [];
async function check(condition, arg, win = page) {
  const end = Date.now() + 4200;
  do {
    if (await win.evaluate(condition, arg)) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  } while (Date.now() < end);
  throw Error('Condition did not settle: ' + String(condition).slice(0, 180));
}
async function selectFirst() {
  await page.locator('.note-row').first().click();
  await page.locator('.note-row').first().focus();
}
async function main() {
  app = await launchTNote(dir, { sourceDir: process.env.T_NOTE_TEST_ROOT });
  await app.evaluate(({ clipboard, dialog }) => {
    global.__keyErrors = [];
    dialog.showErrorBox = (title, text) => global.__keyErrors.push([title, text]);
    clipboard.readText = async () => '异步剪贴板';
    clipboard.writeText = async (text) => {
      global.__testCopied = text;
    };
  });
  page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(4000);
  await page.locator('.ed-title').waitFor();
  assert.equal(await page.evaluate(() => window.fold.readClipboard()), '异步剪贴板');
  await app.evaluate(({ clipboard }) => {
    clipboard.readText = async () => {
      throw Error('Denied by fixture');
    };
  });
  assert.equal(await page.evaluate(() => window.fold.readClipboard()), '');
  await page.evaluate(() => window.fold.command('prefs.set', { key: 'vimMode', value: false }));
  await page.reload();
  await page.locator('.ed-title').waitFor();
  await selectFirst();
  const count = await page.locator('.note-row').count();
  await page.keyboard.press('Meta+d');
  await check((n) => document.querySelectorAll('.note-row').length === n, count + 1);
  await selectFirst();
  const noteId = await page.locator('.note-row').first().getAttribute('data-note-id');
  await page.keyboard.press('p');
  await check(async (id) => (await window.fold.load()).notes.find((x) => x.id === id).pinned, noteId);
  await page.keyboard.press('Meta+Shift+c');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(await app.evaluate(() => global.__testCopied), 't-note://note/' + noteId);
  await page.keyboard.press('Enter');
  await check(() => document.activeElement.classList.contains('ed-title'));
  const outsideCount = await page.locator('.note-row').count();
  await page.keyboard.press('Meta+Backspace');
  await check((n) => document.querySelectorAll('.note-row').length === n, outsideCount);
  await page.keyboard.press('Meta+Control+3');
  await check(
    async (id) => (await window.fold.load()).notes.find((x) => x.id === id).status === 'onHold',
    noteId,
  );
  await page.keyboard.press('Meta+Control+l');
  await check(() => document.activeElement.closest('.note-scroll') !== null);
  await page.keyboard.press('Shift+Tab');
  await check(() => document.activeElement.closest('.rail-scroll') !== null);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  await check(() => document.activeElement.closest('.note-scroll') !== null);
  await page.keyboard.press('Meta+Alt+Shift+f');
  await check(() => document.activeElement.id === 'note-search');
  await page.locator('#note-search').fill('Markdown');
  await page.keyboard.press('Enter');
  await check(() => document.activeElement.closest('.note-scroll') !== null);
  await page.keyboard.press('Meta+k');
  const search = page.getByRole('textbox', { name: 'Telescope search' });
  await search.waitFor();
  await search.fill('b ');
  await search.press('End');
  assert.ok(await page.locator('.picker-items button.picked').last().textContent());
  await search.press('Home');
  await search.press('Meta+Enter');
  await check(() => !!document.querySelector('.workspace-heading'));
  await page.keyboard.press('Meta+k');
  await search.fill('t nowhere');
  await search.press('Escape');
  await check(() => document.querySelector('[aria-label="Telescope search"]').value === 't ');
  await search.press('Escape');
  await check(() => document.querySelector('[aria-label="Telescope search"]').value === '');
  await search.press('Escape');
  await check(() => !document.querySelector('[aria-label="Telescope"]'));
  await page.keyboard.press('Meta+,');
  const pref = await app
    .waitForEvent('window', { predicate: (p) => p !== page, timeout: 700 })
    .catch(() => app.windows().find((w) => w !== page));
  await pref.getByRole('button', { name: 'Keybindings', exact: true }).click();
  await pref.getByRole('textbox', { name: 'Search keybindings' }).fill('core:new-note');
  await pref
    .locator('.fp-key-row')
    .filter({ hasText: /^New noteWorkspace/ })
    .first()
    .click();
  await pref.getByRole('textbox', { name: 'Shortcut sequence' }).fill('cmd-alt-9');
  await pref.getByRole('button', { name: 'Save', exact: true }).click();
  await pref.waitForFunction(() => !document.querySelector('.fp-binding-editor'));
  await pref.close();
  await page.bringToFront();
  await page.keyboard.press('Meta+Alt+9');
  await check(() => document.querySelector('.ed-title')?.value === '');
  await page.locator('.cm-content').focus();
  await page.keyboard.press('Control+Enter');
  const ai = page.getByRole('textbox', { name: 'Editing instruction' });
  await ai.waitFor();
  await ai.press('ArrowDown');
  await check(() => document.querySelector('.ai-presets .key-highlight')?.textContent === 'Summarize');
  await ai.press('Escape');
  await ai.waitFor({ state: 'hidden' });
  await page.locator('.ed-add-tag').click();
  const tag = page.getByRole('textbox', { name: 'Tag name' });
  await tag.waitFor();
  await tag.press('End');
  await check(() => document.querySelector('.ed-menu-tags .key-highlight')?.textContent === 'Markdown');
  await tag.press('Enter');
  await check(() => document.querySelector('.ed-tag')?.textContent === 'Markdown');
  if (await tag.isVisible()) await tag.press('Escape');
  fs.writeFileSync(
    path.join(dir, 'keymap.json'),
    JSON.stringify({ '.note-list-bar': { 'g i': 'core:copy-note-uri' } }),
  );
  await page.evaluate(() => window.fold.system('reloadKeymap'));
  await selectFirst();
  await app.evaluate(() => {
    global.__testCopied = '';
  });
  await page.keyboard.press('g');
  await page.keyboard.press('i');
  await new Promise((r) => setTimeout(r, 100));
  assert.match(await app.evaluate(() => global.__testCopied), /^t-note:\/\/note\//);
  const nBefore = await page.evaluate(async () => (await window.fold.load()).notes.length);
  let opened = app.waitForEvent('window', { predicate: (w) => w !== page });
  await page.keyboard.press('Meta+Shift+n');
  let next = await opened;
  await next.locator('.ed-title').waitFor();
  await check(() => document.querySelector('.ed-title')?.value === '', null, next);
  assert.equal(await next.evaluate(async () => (await window.fold.load()).notes.length), nBefore);
  await next.locator('.ed-title').fill('Separate window note');
  await check(async (n) => (await window.fold.load()).notes.length === n + 1, nBefore, next);
  await next.close();
  await page.bringToFront();
  opened = app.waitForEvent('window', { predicate: (w) => w !== page });
  await page.keyboard.press('Meta+Alt+n');
  next = await opened;
  await next.locator('.ed-title').waitFor();
  assert.equal(await next.evaluate(async () => (await window.fold.load()).notes.length), nBefore + 1);
  await next.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(await app.evaluate(() => global.__keyErrors), []);
  console.log(
    'PASS scoped shortcuts: clipboard IPC, duplicate vs title editing, pin, copy URI, note status, focus, Telescope, preferences and remapping.',
  );
}
main()
  .catch(async (e) => {
    console.error(e);
    if (page && !page.isClosed()) console.error((await page.locator('body').innerText()).slice(-550));
    process.exitCode = 1;
  })
  .finally(async () => {
    if (app) await app.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  });
