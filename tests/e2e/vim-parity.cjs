const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchTNote } = require('../helpers/electron.cjs');

// The standalone runner owns a temporary library. All system-clipboard calls in this
// Electron process go to a mock, so the operator's clipboard is never inspected or edited.
async function checkVimParity(app, page, { hostCommands = true } = {}) {
  await app.evaluate(({ clipboard }) => {
    let content = 'clipboard fixture';
    globalThis.tNoteVimClipboardReads = 0;
    clipboard.readText = async () => {
      globalThis.tNoteVimClipboardReads++;
      return content;
    };
    clipboard.writeText = async (text) => {
      content = text;
    };
  });
  await page.locator('.ed-title').waitFor();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('CodeMirror plugin crashed')) errors.push(m.text());
  });
  const a = 'Vim A — regression',
    b = 'Vim B — regression';
  const body = 'red fox\nsecond line\nthird line\nfourth tail';
  const ids = await page.evaluate(
    async ({ a, b, body }) => {
      for (const [key, value] of Object.entries({
        vimMode: true,
        showLineNumbers: true,
        vimRelativeLineNumbers: true,
        vimUseSystemClipboard: false,
        vimMappings: 'imap jj <Esc>\nnmap Y y$',
      }))
        await window.fold.command('prefs.set', { key, value });
      const book = await window.fold.command('book.create', { name: 'Vim cases' });
      await window.fold.command('book.create', { name: 'Nested Vim book', parentId: book.id });
      const one = await window.fold.command('note.create', { title: a, body, bookId: book.id });
      const two = await window.fold.command('note.create', {
        title: b,
        body: 'destination',
        bookId: book.id,
      });
      return [one.id, two.id];
    },
    { a, b, body },
  );
  await page.reload();
  const input = page.locator('.cm-content');
  async function choose(title) {
    await page
      .locator('.note-row')
      .filter({ has: page.locator('strong', { hasText: title }) })
      .click();
    await page.waitForFunction((t) => document.querySelector('.ed-title')?.value === t, title);
    await input.focus();
    await page.locator('.cm-editor[data-vim-mode="normal"]').waitFor();
  }
  const type = (s) => page.keyboard.type(s);
  const press = (k) => page.keyboard.press(k);
  const mode = (m) => page.locator('.cm-editor.vim-mode-' + m).waitFor({ timeout: 2500 });
  const read = () =>
    input.evaluate((e) => {
      const st = e.cmTile.view.state;
      return {
        body: st.doc.toString(),
        line: st.doc.lineAt(st.selection.main.head).number,
        selected: st.sliceDoc(st.selection.main.from, st.selection.main.to),
      };
    });
  async function ex(cmd) {
    await type(':');
    const field = page.locator('.cm-vim-panel input');
    try {
      await field.waitFor({ timeout: 1800 });
    } catch (error) {
      const snapshot = await page.evaluate(() => ({
        state: (() => {
          const cm = document.querySelector('.cm-content')?.cmTile.view.cm;
          const v = cm.state.vim;
          return {
            mode: v.mode,
            insert: v.insertMode,
            visual: v.visualMode,
            keys: v.inputState?.keyBuffer,
            dialog: cm.state.dialog?.outerHTML.slice(0, 520),
            panelNode: document.querySelector('.cm-vim-panel')?.outerHTML.slice(0, 520),
            statusbar: !!cm.state.statusbar,
            line: cm.getLine(cm.getCursor().line),
          };
        })(),
        active: document.activeElement?.outerHTML.slice(0, 200),
        mode: document.querySelector('.cm-editor')?.dataset.vimMode,
        panels: [...document.querySelectorAll('.cm-panels')].map((n) => n.textContent),
      }));
      throw Error('Could not open Vim prompt for :' + cmd + ' ' + JSON.stringify(snapshot), { cause: error });
    }
    await field.fill(cmd);
    await field.press('Enter');
  }
  await page.locator('.railitem').filter({ hasText: 'Vim cases' }).click();
  await choose(a);
  assert.equal(await page.locator('.cm-vim-panel').count(), 0, 'Normal mode has no permanent panel');
  await type('gg02j');
  assert.equal((await read()).line, 3);
  assert.deepEqual(
    await page
      .locator('.cm-lineNumbers .cm-gutterElement')
      .allTextContents()
      .then((xs) => xs.slice(-4)),
    ['2', '1', '3', '1'],
  );
  await type('viw');
  await mode('visual');
  assert.equal((await read()).selected, 'third');
  await press('Escape');
  await type('V');
  await mode('visual');
  assert.ok((await read()).selected.includes('third line'));
  await press('Escape');
  await type('gg0');
  await press('Control+v');
  await type('jl');
  assert.ok(
    await input.evaluate((e) => e.cmTile.view.state.selection.ranges.length >= 2),
    'Visual block selection',
  );
  await press('Escape');
  await type('gg0cwblue');
  await press('Escape');
  assert.equal((await read()).body.split('\n')[0], 'blue fox');
  await type('u');
  assert.notEqual((await read()).body.split('\n')[0], 'blue fox');
  await press('Control+r');
  assert.equal((await read()).body.split('\n')[0], 'blue fox');
  async function undoToOriginal() {
    for (let i = 0; i < 6 && (await read()).body !== body; i++) await type('u');
    assert.equal((await read()).body, body);
  }
  await undoToOriginal();
  await type('gg0RRED');
  await mode('replace');
  await press('Escape');
  assert.equal((await read()).body.split('\n')[0], 'RED fox');
  await undoToOriginal();
  await type('gg0A!jj');
  await mode('normal');
  assert.equal((await read()).body.split('\n')[0], 'red fox!');
  await type('j.');
  assert.equal((await read()).body.split('\n')[1], 'second line!');
  await type('gg0maG`a');
  assert.equal((await read()).line, 1);
  await type('gg0qaA#');
  await press('Escape');
  await type('jq@a');
  assert.ok(
    (await read()).body
      .split('\n')
      .slice(0, 2)
      .every((line) => line.endsWith('#')),
    'Record and play a macro',
  );
  await type('/');
  let prompt = page.locator('.cm-vim-panel input');
  await prompt.fill('third');
  await prompt.press('Enter');
  assert.equal((await read()).line, 3);
  await ex('%s/line/LINE/g');
  assert.ok((await read()).body.includes('third LINE'));
  await type('gg0"byiwG$"bp');
  assert.ok((await read()).body.endsWith('red'));
  await type('gg0Y');
  await choose(b);
  await type('gg0P');
  assert.ok((await read()).body.includes('red fox!#destination'), 'cross-buffer yank and saved map');
  await choose(a);
  await type('gg0viw`');
  assert.ok((await read()).body.startsWith('`red`'), 'visual backtick wraps the selection');
  await press('Escape');
  await type('gg0');
  await type('Go/');
  await mode('insert');
  const options = page.locator('.cm-tooltip-autocomplete [role="option"]');
  await options.first().waitFor();
  const activeOption = () => page.locator('.cm-tooltip-autocomplete [aria-selected=true]').innerText();
  const firstOption = await activeOption();
  await press('Control+n');
  assert.notEqual(await activeOption(), firstOption, 'Ctrl+N moves completion selection');
  await press('Control+p');
  assert.equal(await activeOption(), firstOption);
  await press('Escape');
  if (await page.locator('.cm-editor.vim-mode-insert').count()) await press('Escape');
  await mode('normal');
  assert.deepEqual(errors, []);
  if (!hostCommands) return;
  // Ex commands dispatch through the real shell, and modal commands respect the active pane.
  await type('GA persisted');
  await press('Escape');
  await ex('w');
  assert.ok(
    (await page.evaluate(() => window.fold.load())).notes
      .find((n) => n.id === ids[0])
      .body.endsWith(' persisted'),
  );
  await ex('side');
  await page.waitForFunction(() => !document.querySelector('.ed-preview-scroll').hidden);
  await ex('preview');
  await exFromEditor('side');
  async function exFromEditor(cmd) {
    // The outgoing pane can still be painted during the transition but no longer accepts input.
    if (await input.evaluate((el) => !!el.closest('[hidden], [inert]')))
      await page.getByRole('button', { name: 'Editor', exact: true }).click();
    await input.focus();
    assert.ok(await input.evaluate((el) => el === document.activeElement));
    await ex(cmd);
  }
  await exFromEditor('cmd core:find-global');
  await page.waitForFunction(() => document.activeElement.id === 'note-search');
  const ordered = await page.locator('[data-note-id]').evaluateAll((ns) => ns.map((n) => n.dataset.noteId));
  const currentIndex = ordered.indexOf(ids[0]);
  await input.focus();
  const step = currentIndex === 0 ? 1 : -1;
  await ex(step === 1 ? 'n' : 'prev');
  await page.waitForFunction(
    (id) => document.querySelector('.note-row[aria-current=page]')?.dataset.noteId === id,
    ordered[currentIndex + step],
  );
  await page.waitForFunction(() => document.activeElement?.classList.contains('cm-content'));
  await ex(step === 1 ? 'prev' : 'next');
  await page.waitForFunction(
    (id) => document.querySelector('.note-row[aria-current=page]')?.dataset.noteId === id,
    ids[0],
  );
  // Switch to a clipboard-backed register, then check both incoming and outgoing text.
  await page.evaluate(async () => {
    await window.fold.command('prefs.set', { key: 'vimUseSystemClipboard', value: true });
  });
  await page.reload();
  await choose(b);
  assert.equal(
    await app.evaluate(() => globalThis.tNoteVimClipboardReads),
    0,
    'Mounting and focusing must not read the system clipboard',
  );
  await type('gg0P');
  assert.ok((await read()).body.includes('clipboard fixture'));
  await type('gg0yiw');
  await page.waitForFunction(() => window.fold.readClipboard() === 'clipboard');
  const selected = page.locator('.note-row[aria-current="page"]');
  await selected.focus();
  const noteIDs = await page
    .locator('[data-note-id]')
    .evaluateAll((rows) => rows.map((row) => row.dataset.noteId));
  const next = noteIDs.indexOf(ids[1]) === noteIDs.length - 1 ? 'k' : 'j';
  await type(next);
  await page.waitForFunction(
    (id) => document.querySelector('.note-row[aria-current=page]')?.dataset.noteId !== id,
    ids[1],
  );
  await type(next === 'k' ? 'j' : 'k');
  await page.waitForFunction(
    (id) => document.querySelector('.note-row[aria-current=page]')?.dataset.noteId === id,
    ids[1],
  );
  await page.evaluate(async (id) => {
    await window.fold.command('note.update', {
      id,
      body: Array.from({ length: 140 }, (_, i) => 'Paragraph ' + i).join('\n\n'),
    });
  }, ids[1]);
  await page.reload();
  await choose(b);
  await ex('preview');
  const preview = page.locator('.ed-preview-scroll');
  await preview.waitFor();
  await preview.focus();
  const position = () => preview.evaluate((e) => e.scrollTop);
  await type('gg');
  assert.equal(await position(), 0);
  await type('j');
  assert.equal(await position(), 30);
  await type('k');
  assert.equal(await position(), 0);
  const height = await preview.evaluate((e) => e.clientHeight);
  await press('Control+d');
  assert.ok(Math.abs((await position()) - height / 2) < 2);
  await press('Control+u');
  assert.ok((await position()) < 2);
  await press('Control+f');
  assert.ok(Math.abs((await position()) - height) < 2);
  await press('Control+b');
  assert.ok((await position()) < 2);
  await press('Shift+g');
  assert.ok((await position()) > height);
  await press('Shift+h');
  assert.equal(await position(), 0);
  const rootBook = page.locator('.railitem').filter({ hasText: 'Vim cases' });
  const childBook = page.locator('.railitem').filter({ hasText: 'Nested Vim book' });
  await rootBook.focus();
  await type('h');
  await childBook.waitFor({ state: 'hidden' });
  await type('l');
  await childBook.waitFor();
  await type('j');
  await page.waitForFunction(() => document.activeElement?.textContent.includes('Nested Vim book'));
  await type('k');
  await page.waitForFunction(() => document.activeElement?.textContent.includes('Vim cases'));
  assert.deepEqual(errors, []);
}

module.exports = { checkVimParity };
if (require.main === module) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-vim-test-'));
  require('../helpers/english-profile.cjs')(profile);
  let app;
  (async () => {
    app = await launchTNote(profile, { sourceDir: process.env.T_NOTE_VIM_SOURCE, timeout: 20000 });
    const page = await app.firstWindow();
    page.setDefaultTimeout(4500);
    await checkVimParity(app, page, { hostCommands: process.env.T_NOTE_EDITOR_ONLY !== '1' });
    console.log(
      'PASS: Vim modes, ranges, relative numbers, marks, register transfer, macro replay, repeat, search, substitution, user mappings' +
        (process.env.T_NOTE_EDITOR_ONLY === '1'
          ? ''
          : ', Ex routing, list/preview navigation and host clipboard') +
        '.',
    );
  })()
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(async () => {
      if (app) await app.close();
      fs.rmSync(profile, { recursive: true, force: true });
    });
}
