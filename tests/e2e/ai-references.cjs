const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchTNote } = require('../helpers/electron.cjs');
const { openLibrary } = require('../../src/main/storage/library.cjs');

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-references-'));
  let app;
  try {
    const library = openLibrary(dir);
    const title = 'Release [notes]';
    const body = '# Intro\n\nFirst **bold** line\nsecond line\n\n' + 'Long note. '.repeat(60) + '\n\n> Nested **quote**';
    let source, other;
    try {
      library.command('prefs.set', { key: 'language', value: 'en' });
      library.command('prefs.set', { key: 'vimMode', value: false });
      source = library.command('note.create', { title, body });
      other = library.command('note.create', { title, body: 'Different note' });
    } finally {
      library.close();
    }
    app = await launchTNote(dir);
    await app.evaluate(({ clipboard }) => {
      let copied = '';
      clipboard.readText = async () => copied;
      clipboard.writeText = async (value) => { copied = value; };
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(5000);
    const row = (id) => page.locator('[data-note-id="' + id + '"].note-row');
    const expectClipboard = (value) => page.waitForFunction(
      (expected) => window.fold.readClipboard() === expected, value, { timeout: 5000 },
    );
    const link = (anchor = '') => '[Release \\[notes\\]](t-note://note/' + source.id + anchor + ')';

    await row(other.id).click();
    await row(source.id).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Copy Note Reference for AI' }).click();
    await expectClipboard('Note: ' + link() + '\n\n' + body);

    const editor = page.locator('.cm-content');
    await editor.evaluate((el) => {
      const v = el.cmTile.view;
      const { doc } = v.state;
      // A backwards selection ending at the next line start includes its newline.
      v.dispatch({ selection: { anchor: doc.line(5).from, head: doc.line(3).from + 6 } });
    });
    await page.locator('.cm-line').filter({ hasText: 'second line' }).click({ button: 'right' });
    await page.getByRole('button', { name: 'Copy Selection Reference for AI' }).click();
    await expectClipboard('Selection: ' + link('#L3-L4') + '\n\n**bold** line\nsecond line\n');

    await page.keyboard.press('Meta+e');
    async function copyPreviewText(word) {
      const el = page.locator('.ed-preview-body strong').filter({ hasText: word });
      await el.evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
      });
      await el.click({ button: 'right' });
      await page.getByRole('button', { name: 'Copy Selection Reference for AI' }).click();
    }
    await copyPreviewText('bold');
    await expectClipboard('Selection: ' + link('#L3') + '\n\nbold');
    await page.locator('.ed-note-actions-trigger').click();
    await page.getByRole('menuitem', { name: 'Copy Note Reference for AI' }).click();
    await expectClipboard('Note: ' + link() + '\n\n' + body);

    await page.keyboard.press('Meta+p');
    await editor.evaluate((el) => {
      el.cmTile.view.dispatch({ changes: { from: 0, insert: 'Earlier edit\n\n' } });
    });
    await page.locator('.ed-preview-body blockquote[data-source-line="10"]').waitFor();
    await copyPreviewText('quote');
    await expectClipboard('Selection: ' + link('#L10') + '\n\nquote');
    const uri = (await page.evaluate(() => window.fold.readClipboard())).match(/\((t-note:\/\/[^)]+)\)/)[1];
    await row(other.id).click();
    await app.evaluate(({ app }, href) => app.emit('open-url', { preventDefault() {} }, href), uri);
    await page.waitForFunction(() => {
      const state = document.querySelector('.cm-content')?.cmTile?.view.state;
      return state && state.sliceDoc(state.selection.main.from, state.selection.main.to) === '> Nested **quote**';
    });
    assert.equal(await row(source.id).getAttribute('aria-current'), 'page');
    console.log('PASS: full-note and selected-text AI references in the note list, editor and preview.');
  } finally {
    if (app) await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
