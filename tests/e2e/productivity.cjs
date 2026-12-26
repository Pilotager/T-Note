'use strict';
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { launchTNote } = require('../helpers/electron.cjs');
const { openLibrary } = require('../../src/main/storage/library.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-productivity-'));
async function run() {
  const lib = openLibrary(dir);
  lib.command('prefs.set', { key: 'language', value: 'en' });
  lib.command('note.create', { id: 'cleared', body: 'Old text', updatedAt: 1 });
  lib.command('note.update', { id: 'cleared', body: 'Old note', updatedAt: 2 });
  lib.command('note.create', {
    id: 'next',
    title: 'Next',
    body: 'See [here](t-note://note/doc)\n\n## Hello world',
    updatedAt: 3,
  });
  lib.command('note.create', {
    id: 'doc',
    title: 'Editor',
    body: 'first\n\n## Heading\n\n**bold** and [example](https://example.org)\n\n| one | two |\n| --- | --- |\n| a | b |',
    updatedAt: 4,
  });
  const previous = lib.command('note.create', {
    id: 'agent',
    body: 'left\ncenter\nright',
    title: 'Agent',
    updatedAt: 1,
  });
  lib.command('note.update', { id: 'agent', body: 'one\ncenter\nthree', updatedAt: 2 });
  lib.command('agent.record', { id: 'agent', client: 'test', action: 'patch_note', before: previous });
  lib.command('note.create', {
    id: 'conflict',
    body: 'changed',
    title: 'Next (conflict copy)',
    updatedAt: 2,
  });
  lib.close();
  const app = await launchTNote(dir, { timeout: 12000 });
  try {
    const p = await app.firstWindow();
    p.setDefaultTimeout(5500);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
    );
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 200));
    });
    const btn = (name) => p.getByRole('button', { name, exact: true });
    const open = async (name) => {
      await p.keyboard.press('Meta+k');
      const search = p.getByLabel('Telescope search');
      await search.fill('> ' + name);
      await p.locator('.picker-items button').filter({ hasText: name }).first().click();
      await p.getByRole('dialog', { name, exact: true }).waitFor();
    };
    // The picker and its next dialog can both be animating out. Wait for both.
    const waitForDialogsToClose = () => p.waitForFunction(() => !document.querySelector('.modal-shade'));
    const leave = async () => {
      await p.keyboard.press('Escape');
      await waitForDialogsToClose();
    };
    const doc = p.locator('.cm-content');
    await doc.waitFor();
    const original = await doc.evaluate((el) => el.cmTile.view.state.doc.toString());
    const toggleLive = async () => {
      await p.keyboard.press('Meta+k');
      await p.getByLabel('Telescope search').fill('> Live Preview');
      await p.getByLabel('Telescope search').press('Enter');
      await waitForDialogsToClose();
    };
    await toggleLive();
    await p.waitForFunction(() => !!document.querySelector('.fold-editor[data-live]'));
    await p.waitForFunction(() => !document.querySelector('.cm-content').textContent.includes('**bold**'));
    assert.equal(await doc.evaluate((el) => el.cmTile.view.state.doc.toString()), original);
    await toggleLive();
    await doc.evaluate((el) => {
      const v = el.cmTile.view;
      v.focus();
      v.dispatch({ selection: { anchor: v.state.doc.line(7).from + 2 } });
    });
    await btn('Edit Table').click();
    await p.locator('.grid-table input').first().fill('changed');
    await p.locator('.work-panel button.primary').click();
    await p.waitForFunction(async () =>
      (await window.fold.command('note.get', { id: 'doc' })).body.includes('changed'),
    );
    await waitForDialogsToClose();
    await open('Manage links…');
    await p.locator('.link-network button').filter({ hasText: 'Next' }).waitFor();
    await leave();
    await open('Library Health');
    await btn('Rebuild indexes and check again').waitFor();
    await leave();
    const preferences = app.waitForEvent('window');
    await p.keyboard.press('Meta+k');
    await p.getByLabel('Telescope search').fill('> Writing Preferences');
    await p.getByLabel('Telescope search').press('Enter');
    const settings = await preferences;
    await settings.getByText('Writing Preferences', { exact: true }).click();
    await settings.getByRole('switch', { name: 'Typewriter mode' }).waitFor();
    await settings.getByRole('switch', { name: 'Auto-close brackets and quotes' }).click();
    await p.waitForFunction(
      async () => (await window.fold.command('prefs.get')).prefs.autoCloseBrackets === false,
    );
    await settings.close();
    await open('Review AI Changes');
    await p.locator('.review-part input').first().uncheck();
    await btn('Keep selected changes').click();
    await p.waitForFunction(
      async () => (await window.fold.command('note.get', { id: 'agent' })).body === 'left\ncenter\nthree',
    );
    await leave();
    await open('Resolve Conflicts');
    await btn('Use copy text').click();
    assert.equal(await p.locator('.work-panel textarea').inputValue(), 'changed');
    await leave();
    await open('Save Note as Template');
    await p.locator('.fieldform input').first().fill('Review template');
    await p.locator('.fieldform button.primary').click();
    await p.waitForFunction(
      async () => (await window.fold.command('prefs.get')).prefs.templates?.[0].name === 'Review template',
    );
    await waitForDialogsToClose();
    await p.keyboard.press('Meta+Control+t');
    await p.getByRole('dialog', { name: 'Task Center' }).waitFor();
    await leave();
    await open('Replace Across Notes');
    await p.locator('.work-panel input').nth(0).fill('changed');
    await p.locator('.work-panel input').nth(1).fill('new');
    await p.locator('.work-panel button').filter({ hasText: 'Preview' }).click();
    await btn('Replace in 2 notes').click();
    await waitForDialogsToClose();
    await p.locator('.undo-action').click();
    await p.waitForFunction(async () =>
      (await window.fold.command('note.get', { id: 'doc' })).body.includes('changed'),
    );
    await p.locator('[data-note-id="cleared"]').click();
    await p.waitForFunction(() => document.querySelector('.cm-content')?.textContent.includes('Old note'));
    await doc.fill('');
    await p.evaluate(() => window.fold.system('flush'));
    await p.locator('[data-note-id="doc"]').click();
    await p.waitForFunction(() => document.querySelector('.cm-content')?.textContent.includes('changed'));
    assert.equal(
      await p.evaluate(async () => (await window.fold.command('revision.list', { id: 'cleared' })).length),
      2,
    );
    await p.locator('[data-view="split"]').first().click();
    await btn('Toggle Inspector').click();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 640));
    await p.waitForFunction(
      () => innerWidth === 800 && document.querySelector('.ed-source-pane').clientWidth > 200,
    );
    assert.equal(
      await p.locator('.ed-inspector').evaluate((el) => getComputedStyle(el).position),
      'absolute',
    );
    assert.deepEqual(errors, []);
    console.log(
      'PASS AI hunk review, conflict diff, templates, shortcuts, live Markdown, table cells, links, integrity, writing settings, batch replace/undo, old note history and compact layout',
    );
  } catch (e) {
    const p = app.windows()[0];
    if (p) console.log((await p.locator('body').innerText()).slice(-540));
    throw e;
  } finally {
    await app.close();
  }
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => fs.rmSync(dir, { recursive: true, force: true }));
