const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { launchTNote } = require('../helpers/electron.cjs');
const { openLibrary } = require('../../src/main/storage/library.cjs');

async function restoreWorkspaces() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tnote-windows-'));
  const open = () => launchTNote(dir, { env: { T_NOTE_RESTORE_WINDOWS: '1' } });
  let app;
  try {
    const lib = openLibrary(dir);
    lib.command('prefs.set', { key: 'language', value: 'en' });
    const a = lib.command('book.create', { name: 'Work' });
    const b = lib.command('book.create', { name: 'Home' });
    for (let i = 0; i < 80; i++)
      lib.command('note.create', {
        id: 'note' + i,
        title: 'Note ' + i,
        body: 'ordinary text ' + i,
        updatedAt: 100 - i,
        bookId: a.id,
        pinned: i === 1,
      });
    lib.command('note.create', {
      id: 'home',
      title: 'Home note',
      body: 'home content',
      updatedAt: 1,
      bookId: b.id,
    });
    lib.close();
    app = await open();
    const p = await app.firstWindow();
    p.setDefaultTimeout(5500);
    const title = (p, value) =>
      p.waitForFunction((v) => document.querySelector('.ed-title')?.value === v, value, { timeout: 6500 });
    const select = async (id) => p.locator('[data-scope="book:' + id + '"]').click();
    await p.emulateMedia({ reducedMotion: 'reduce' });
    const preferences = app.waitForEvent('window');
    await p.evaluate(() => window.fold.system('preferences', { tab: 'General' }));
    const settings = await preferences;
    settings.setDefaultTimeout(5000);
    const toggle = settings.getByRole('switch', { name: 'Count feature usage' });
    await toggle.waitFor();
    assert.ok(!(await toggle.isChecked()));
    await toggle.click();
    await settings.getByText('Last 30 days', { exact: true }).waitFor();
    await settings.getByRole('switch', { name: 'Pin Task Center to sidebar' }).click();
    await settings.close();
    await p.getByRole('button', { name: 'Task Center', exact: true }).click();
    await p.getByRole('dialog', { name: 'Task Center' }).waitFor();
    await p.keyboard.press('Escape');
    await p.waitForFunction(async () => (await window.fold.system('usage.get')).counts.tasks === 1);
    await p.locator('[data-note-id="note1"]').click();
    await p.locator('[data-note-id="note2"]').click({ modifiers: ['Meta'] });
    const links = await p.locator('[data-note-id="note1"]').evaluate((el) => {
      const dataTransfer = new DataTransfer();
      el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
      return dataTransfer.getData('text/plain');
    });
    assert.equal(links, '[Note 1](t-note://note/note1)\n[Note 2](t-note://note/note2)');
    await p.locator('[data-note-id="note1"] [role="link"]').click();
    await p.waitForFunction(() => document.querySelector('.scope-title')?.textContent === 'Work');
    await p.locator('[data-scope="favorites"]').click();
    await title(p, 'Note 1');
    assert.equal(await p.locator('.note-row').count(), 1);
    await select(a.id);
    await p.locator('[data-note-id="note0"]').waitFor();
    await p.locator('.note-scroll').evaluate((el) => (el.scrollTop = 2100));
    await p.locator('[data-note-id="note27"]').click();
    await title(p, 'Note 27');
    await p.locator('[data-view="split"]').click();
    await p.locator('.cm-content').evaluate((el) => el.cmTile.view.dispatch({ selection: { anchor: 5 } }));
    const top = await p.locator('.note-scroll').evaluate((el) => el.scrollTop);
    await select(b.id);
    await title(p, 'Home note');
    await select(a.id);
    await title(p, 'Note 27');
    assert.ok(Math.abs((await p.locator('.note-scroll').evaluate((el) => el.scrollTop)) - top) < 5);
    const win = app.waitForEvent('window');
    await p.evaluate(() => window.fold.system('newWindow', { id: 'home' }));
    const other = await win;
    await title(other, 'Home note');
    await other.locator('[data-view="preview"]').click();
    await other.getByRole('button', { name: 'Toggle Inspector', exact: true }).click();
    await other.locator('.ed-inspector').waitFor();
    await app.close();
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'window-state.json')));
    assert.deepEqual(
      saved.windows.map((w) => w.slot),
      [0, 1],
    );
    app = await open();
    await app.firstWindow();
    for (let n = 0; n < 100 && app.windows().length < 2; n++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(app.windows().length, 2);
    for (const page of app.windows()) {
      await page.locator('.ed-title').waitFor({ timeout: 5000 });
      const slot = await page.evaluate(() => window.fold.windowSlot);
      await title(page, slot ? 'Home note' : 'Note 27');
      await page
        .locator('[data-view="' + (slot ? 'preview' : 'split') + '"][aria-pressed="true"]')
        .waitFor({ timeout: 5000 });
      assert.equal(await page.locator('.ed-inspector').count(), slot);
      if (!slot) {
        await page.waitForFunction(
          () => document.querySelector('.cm-content')?.cmTile?.view.state.selection.main.head === 5,
          null,
          { timeout: 4500 },
        );
        assert.ok(Math.abs((await page.locator('.note-scroll').evaluate((el) => el.scrollTop)) - top) < 5);
      }
    }
    console.log(
      'PASS favorites, notebook position, independent window sessions, inspector and view restoration',
    );
  } finally {
    await app?.close().catch(() => {});
    fs.rmSync(dir, { force: true, recursive: true });
  }
}
module.exports = restoreWorkspaces;
if (require.main === module)
  restoreWorkspaces().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
