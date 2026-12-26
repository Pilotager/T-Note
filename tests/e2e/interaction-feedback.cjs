'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { launchTNote } = require('../helpers/electron.cjs');
const { openLibrary } = require('../../src/main/storage/library.cjs');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-feedback-'));
  const lib = openLibrary(dir);
  lib.command('prefs.set', { key: 'language', value: 'en' });
  const book = lib.command('book.create', { name: 'Build' });
  const next = lib.command('book.create', { name: 'Archive' });
  const child = lib.command('book.create', { parentId: book.id, name: 'Docs' });
  const body =
    '# Notes\n\nKeep the cursor here.\n\nFirst item\n\nMiddle\n\nLast item\n\n- [ ] Ship\n- [ ] Test';
  lib.command('note.create', { id: 'two', title: 'Second note', bookId: book.id, body, updatedAt: 2 });
  lib.command('note.create', { id: 'one', title: 'First note', bookId: book.id, body, updatedAt: 3 });
  lib.close();
  const app = await launchTNote(dir);
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.setDefaultTimeout(5500);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const row = (id) => page.locator('.note-row[data-note-id="' + id + '"]');
    const group = (id) => page.locator('[data-scope="book:' + id + '"]');
    const mode = (id) => page.locator('.ed-modes [data-view="' + id + '"]');
    const wait = (ms) => page.waitForTimeout(ms);
    await row('one').waitFor();
    await wait(250);
    const cm = page.locator('.cm-content');
    const saving = page.locator('.save-indicator[role=status]');
    const animating = (selector) =>
      page.waitForFunction(
        (s) =>
          document
            .querySelector(s)
            ?.getAnimations()
            .some((a) => a.id === 'content-reveal'),
        selector,
        { timeout: 1600 },
      );
    await row('two').click();
    await animating('.ed-panes');
    await group(book.id).click();
    await animating('.note-scroll');
    await row('one').click();
    await wait(220);
    const widths = await page.evaluate(async () => {
      const left = document.querySelector('.ed-source-pane');
      const right = document.querySelector('.ed-preview-scroll');
      const frames = [];
      document.querySelector('[data-view=split]').click();
      const now = performance.now();
      do {
        await new Promise(requestAnimationFrame);
        frames.push([left.offsetWidth, right.offsetWidth]);
      } while (performance.now() - now < 340);
      return frames;
    });
    const last = widths.at(-1);
    assert.ok(last[0] > 0 && Math.abs(last[0] - last[1]) <= 1);
    assert.ok(
      widths.some(([a, b]) => b > 0 && a > b + 1),
      'divider should move through intermediate widths',
    );
    const task = page.locator('.ed-preview-body .preview-task').first();
    await task.check();
    await page.waitForFunction(() => {
      const fill = document.querySelector('.ed-task-progress-bar .progress');
      const x = new DOMMatrix(getComputedStyle(fill).transform).a;
      return x > 0 && x < 0.5;
    });
    await saving.filter({ hasText: 'Saving' }).waitFor();
    await saving.filter({ hasText: 'Saved locally' }).waitFor();
    await page.waitForFunction(
      () =>
        Math.abs(
          new DOMMatrix(
            getComputedStyle(document.querySelector('.note-row.selected .list-task-bar .progress')).transform,
          ).a - 0.5,
        ) < 0.001,
    );
    await page.keyboard.press('Meta+k');
    await page.getByLabel('Telescope search').fill('> Default Light');
    await page.getByLabel('Telescope search').press('Enter');
    await page.locator('.desktop.theme-light').waitFor();
    await page.waitForFunction(() =>
      ['.rail', '.editor-shell', '.ed-preview-metadata'].every((s) =>
        document
          .querySelector(s)
          .getAnimations()
          .some((a) => a.transitionProperty === (s === '.ed-preview-metadata' ? 'color' : 'background-color')),
      ),
    );
    await wait(220);
    const drag = async (from, to, position = 0.5, drop = false) => {
      const target = await to.elementHandle();
      await from.evaluate(
        (el, { target, position, drop }) => {
          const rect = target.getBoundingClientRect();
          const dataTransfer = new DataTransfer();
          const send = (node, type) =>
            node.dispatchEvent(
              new DragEvent(type, {
                bubbles: true,
                cancelable: true,
                dataTransfer,
                clientY: rect.top + position * rect.height,
              }),
            );
          send(el, 'dragstart');
          send(target, 'dragover');
          if (drop) {
            send(target, 'drop');
            send(el, 'dragend');
          }
        },
        { target, position, drop },
      );
    };
    await drag(row('two'), group(next.id));
    await page.locator('.navline.drop-inside').waitFor();
    await page.locator('.drop-description', { hasText: 'Archive' }).waitFor();
    await row('two').dispatchEvent('dragend');
    await page.locator('.drop-description').waitFor({ state: 'detached' });
    await drag(group(book.id), group(child.id));
    assert.equal(await page.locator('.drop-description').count(), 0);
    await group(book.id).dispatchEvent('dragend');
    await drag(group(next.id), group(book.id), 0.04);
    await page.locator('.navline.drop-before').waitFor();
    await group(next.id).dispatchEvent('dragend');
    await drag(row('two'), group(next.id), 0.5, true);
    await page.waitForFunction(
      async (id) => (await window.fold.command('note.get', { id: 'two' })).bookId === id,
      next.id,
    );
    await page.locator('.drop-description').waitFor({ state: 'detached' });
    await cm.evaluate((el) => {
      const view = el.cmTile.view;
      view.dispatch({ selection: { anchor: view.state.doc.line(3).from + 4 } });
    });

    const server = net.createServer();
    const port = await new Promise((resolve, reject) =>
      server.on('error', reject).listen(0, '127.0.0.1', () => {
        const p = server.address().port;
        server.close(() => resolve(p));
      }),
    );
    const { url, token } = await page.evaluate(async (port) => {
      await window.fold.service('settings:set', { mcpPort: port, mcpEnabled: true, mcpWritable: true });
      return window.fold.service('mcp:credentials');
    }, port);
    async function call(name, args) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({
          id: 1,
          jsonrpc: '2.0',
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      });
      const result = (await response.json()).result;
      assert.ok(!result.isError, result.content[0].text);
    }
    await call('read_note', { id: 'one' });
    await page.locator('.agent-flash.read').waitFor();
    assert.equal(await page.locator('.agent-edited').count(), 0);
    await call('patch_note', { id: 'one', find: 'item', replace: 'change', replaceAll: true });
    await page.locator('.cm-line.agent-edited').first().waitFor();
    await page.locator('.ed-preview-body .agent-edited').first().waitFor();
    for (const selector of ['.cm-line.agent-edited', '.ed-preview-body .agent-edited'])
      assert.deepEqual(await page.locator(selector).allTextContents(), ['First change', 'Last change']);
    const cursor = () =>
      cm.evaluate((el) => {
        const s = el.cmTile.view.state;
        return s.doc.lineAt(s.selection.main.head).number;
      });
    assert.equal(await cursor(), 3);
    await page.waitForFunction(() => !document.querySelector('.agent-edited'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await call('patch_note', { id: 'one', find: 'First change', replace: 'Updated' });
    await page.locator('.cm-line.agent-edited').waitFor();
    assert.equal(
      await page.locator('.cm-line.agent-edited').evaluate((el) => getComputedStyle(el).animationName),
      'none',
    );
    await mode('preview').click();
    assert.equal(await page.locator('.ed-source-pane').evaluate((el) => el.offsetWidth), 0);
    await mode('edit').click();
    await page.locator('[data-scope="all"]').click();
    await row('one').click();
    await row('two').click({ button: 'middle' });
    const tabs = page.locator('.editor-tab');
    await tabs.nth(1).waitFor();
    await drag(tabs.first(), tabs.nth(1));
    assert.equal(await tabs.nth(1).getAttribute('data-drop'), 'after');
    await tabs.first().dispatchEvent('dragend');
    assert.equal(await page.locator('.editor-tab[data-drop]').count(), 0);
    await drag(tabs.first(), tabs.nth(1), 0.5, true);
    await tabs.first().filter({ hasText: 'Second note' }).waitFor();
    assert.equal(
      await page
        .locator('.ed-panes,.note-scroll')
        .evaluateAll((els) => els.some((el) => el.getAnimations().length > 0)),
      false,
    );
    assert.deepEqual(errors, []);
    console.log(
      'PASS note and scope reveals, divider, progress, saves, theme, drag targets, agent highlights and reduced motion',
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
