const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { launchTNote } = require('../helpers/electron.cjs');

async function checkEditorKeymap(page) {
  const prefs = (await page.evaluate(() => window.fold.load())).prefs;
  await page.evaluate(async () => {
    await window.fold.command('prefs.set', { key: 'vimMode', value: false });
    await window.fold.command('prefs.set', { key: 'sublimeKeymap', value: false });
    await window.fold.command('prefs.set', { key: 'showLineNumbers', value: true });
  });
  await page.reload();
  const body = page.getByRole('textbox', { name: 'Markdown editor' }),
    title = page.getByRole('textbox', { name: 'Note title' });
  await body.waitFor();
  const documentId = await page.locator('.note-row[aria-current=page]').getAttribute('data-note-id');
  const read = () =>
    page.evaluate(async (id) => {
      await window.fold.system('flush');
      return (await window.fold.load()).notes.find((x) => x.id === id)?.body;
    }, documentId);
  async function expectBody(value) {
    const until = Date.now() + 2400;
    let current;
    do {
      current = await read();
      if (current === value) return;
      await new Promise((r) => setTimeout(r, 25));
    } while (Date.now() < until);
    assert.equal(current, value);
  }
  const keyboard = page.keyboard;
  async function replaceBody(text) {
    await body.focus();
    await keyboard.press('Meta+a');
    await keyboard.insertText(text);
    await expectBody(text);
  }
  await replaceBody('alpha\nBeta\ngamma');
  await keyboard.press('Meta+Home');
  await keyboard.press('Meta+Alt+[');
  assert.equal(await page.locator('.cm-foldGutter, .cm-foldPlaceholder').count(), 0);
  const layout = await page.locator('.cm-scroller').evaluate((scroller) => {
    const textRect = (selector) => {
      const range = document.createRange();
      range.selectNodeContents(scroller.querySelector(selector));
      return range.getClientRects()[0];
    };
    const number = textRect('.cm-lineNumbers .cm-activeLineGutter');
    const line = textRect('.cm-line.cm-activeLine');
    return {
      inset: line.left - scroller.getBoundingClientRect().left,
      gap: line.left - number.right,
      offset: number.bottom - line.bottom,
    };
  });
  assert.ok(layout.inset <= 30 && layout.gap >= 4, 'Keep line numbers compact and clear of the text');
  assert.ok(Math.abs(layout.offset) < 1, 'Line number and text must share a baseline');
  await keyboard.press('Alt+ArrowDown');
  await expectBody('Beta\nalpha\ngamma');
  // CodeMirror groups adjacent edits for 500 ms. Test the independent delete/undo path.
  await new Promise((resolve) => setTimeout(resolve, 550));
  await keyboard.press('Meta+d');
  await expectBody('Beta\ngamma');
  await keyboard.press('Meta+z');
  await expectBody('Beta\nalpha\ngamma');
  await keyboard.press('Meta+a');
  await keyboard.press('F5');
  await expectBody('alpha\nBeta\ngamma');
  await keyboard.press('Shift+F5');
  await expectBody('gamma\nBeta\nalpha');
  await keyboard.press('Meta+Home');
  await keyboard.press('Meta+Enter');
  await expectBody('gamma\n\nBeta\nalpha');
  // Replace the full multiline selection with physical key events. Chromium used
  // to leave a spurious terminal line break in the persisted Markdown.
  await keyboard.press('Meta+a');
  await keyboard.type('one two');
  await expectBody('one two');
  await keyboard.press('Meta+a');
  await keyboard.press('Meta+b');
  await expectBody('**one two**');
  await keyboard.press('Meta+b');
  await expectBody('one two');
  await keyboard.press('Meta+a');
  await keyboard.press('Meta+Alt+k');
  const form = page.getByRole('dialog', { name: 'Insert Link' });
  await form.waitFor();
  await form.getByLabel('URL').fill('https://example.org/notes');
  await form.getByRole('button', { name: 'Insert', exact: true }).click();
  await expectBody('[one two](https://example.org/notes)');
  await replaceBody('yellow blue yellow');
  await keyboard.press('Meta+Alt+f');
  const search = page.locator('.cm-search');
  await search.waitFor();
  assert.equal(
    await search.locator('input[name=replace]').evaluate((n) => n === document.activeElement),
    true,
  );
  await search.locator('input[name=search]').fill('yellow');
  await search.locator('input[name=replace]').fill('red');
  await keyboard.press('Meta+Enter');
  await expectBody('red blue red');
  await keyboard.press('Escape');
  await replaceBody('| A | B |\n| --- | --- |\n| one | two |');
  await page
    .locator('.cm-line')
    .filter({ hasText: '| one | two |' })
    .click({ position: { x: 27, y: 6 } });
  await page.locator('.cm-editor.table-editor-active').waitFor();
  await keyboard.press('Meta+Alt+ArrowUp');
  assert.match(await read(), /:-+:/);
  await keyboard.press('Alt+Enter');
  assert.equal((await read()).split('\n').length, 4);
  await replaceBody('Heading\ntext');
  await keyboard.press('Meta+Home');
  await keyboard.press('ArrowUp');
  assert.equal(await title.evaluate((n) => n === document.activeElement), true);
  await keyboard.press('End');
  await keyboard.press('ArrowDown');
  assert.equal(await body.evaluate((n) => n === document.activeElement), true);
  await replaceBody('10. parent\n11. child\n12. next');
  await keyboard.press('Meta+Home');
  await keyboard.press('ArrowDown');
  await keyboard.press('Tab');
  await expectBody('10. parent\n    1. child\n11. next');
  await keyboard.press('Shift+Tab');
  await expectBody('10. parent\n11. child\n12. next');
  await replaceBody('Moon **light**\n\nmoon Light');
  await keyboard.press('Meta+e');
  await keyboard.press('Meta+f');
  const previewFind = page.getByRole('textbox', { name: 'Find in preview' });
  await previewFind.fill('Moon light');
  await page.waitForFunction(() => document.querySelector('.ed-findbar small')?.textContent.includes('/ 2'));
  await keyboard.press('Meta+Alt+c');
  await page.waitForFunction(() => document.querySelector('.ed-findbar small')?.textContent.includes('/ 1'));
  await keyboard.press('Meta+Alt+r');
  await previewFind.fill('M.o[nN]');
  await page.waitForFunction(() => document.querySelector('.ed-findbar small')?.textContent.includes('/ 1'));
  await keyboard.press('Escape');
  await keyboard.press('Meta+e');
  await page.evaluate(async () => {
    await window.fold.command('prefs.set', { key: 'sublimeKeymap', value: true });
    await window.fold.command('prefs.set', { key: 'showLineNumbers', value: false });
  });
  await page.reload();
  await body.waitFor();
  assert.equal(await page.locator('.cm-gutters').count(), 0);
  await replaceBody('word word word');
  await keyboard.press('Meta+Home');
  await keyboard.press('Meta+d');
  await keyboard.press('Meta+d');
  await keyboard.press('Meta+k');
  await keyboard.press('Meta+d');
  await keyboard.insertText('X');
  await expectBody('X word X');
  await page.evaluate(async (prefs) => {
    await window.fold.command('prefs.set', { key: 'vimMode', value: prefs.vimMode ?? false });
    await window.fold.command('prefs.set', { key: 'sublimeKeymap', value: prefs.sublimeKeymap ?? false });
    await window.fold.command('prefs.set', { key: 'showLineNumbers', value: prefs.showLineNumbers ?? false });
  }, prefs);
}
module.exports = { checkEditorKeymap };
if (require.main === module) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-editor-keymap-'));
  require('../helpers/english-profile.cjs')(dir);
  (async () => {
    let app, p;
    try {
      app = await launchTNote(dir, { sourceDir: process.env.T_NOTE_SOURCE });
      let mainError = '';
      app.process().stderr.on('data', (chunk) => {
        const line = chunk.toString();
        if (line.includes('T_NOTE_TEST_MAIN_ERROR') || line.includes('Uncaught Exception')) {
          mainError = line;
          app.process().kill('SIGTERM');
        }
      });
      await app.evaluate(({ dialog }) => {
        dialog.showErrorBox = (title, detail) => {
          process.stderr.write('T_NOTE_TEST_MAIN_ERROR ' + title + ' ' + detail + '\n');
        };
      });
      p = await app.firstWindow();
      await p.bringToFront();
      await p.emulateMedia({ reducedMotion: 'reduce' });
      p.setDefaultTimeout(8000);
      p.on('pageerror', (e) => console.error(e.stack));
      await p.locator('.ed-title').waitFor();
      await checkEditorKeymap(p);
      assert.equal(mainError, '');
      console.log(
        'PASS editor keymap: movement, selection, line edits, Markdown, search/replace, table, title and Sublime chords',
      );
    } catch (e) {
      if (p) {
        console.error(
          await p
            .locator('body')
            .innerText({ timeout: 500 })
            .catch(() => ''),
        );
        console.error(
          await p.evaluate(() =>
            [...document.querySelectorAll('.desktop,.editor-shell,.ed-top,.ed-source-pane,.cm-editor')].map(
              (e) => [e.className, e.clientWidth, e.clientHeight, getComputedStyle(e).display],
            ),
          ),
        );
        console.error(
          'focus',
          await p.evaluate(() => document.activeElement?.outerHTML.slice(0, 250)).catch(() => ''),
        );
      }
      throw e;
    } finally {
      await app?.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  })().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
