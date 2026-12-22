'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchTNote } = require('../helpers/electron.cjs');
const { openLibrary } = require('../../src/main/storage/library.cjs');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-feedback-'));
  const lib = openLibrary(dir);
  lib.command('prefs.set', { key: 'language', value: 'en' });
  const book = lib.command('book.create', { name: 'Build' });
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
    await page.getByLabel('Telescope search').fill('h Default Light');
    await page.getByLabel('Telescope search').press('Enter');
    await page.locator('.desktop.theme-light').waitFor();
    await page.waitForFunction(() =>
      ['.rail', '.editor-shell', '.ed-preview-metadata'].every((s) =>
        document
          .querySelector(s)
          .getAnimations()
          .some((a) => a.transitionProperty === 'background-color'),
      ),
    );
    await wait(220);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mode('preview').click();
    assert.equal(await page.locator('.ed-source-pane').evaluate((el) => el.offsetWidth), 0);
    await mode('edit').click();
    await page.locator('[data-scope="all"]').click();
    await row('one').click();
    assert.equal(
      await page
        .locator('.ed-panes,.note-scroll')
        .evaluateAll((els) => els.some((el) => el.getAnimations().length > 0)),
      false,
    );
    assert.deepEqual(errors, []);
    console.log(
      'PASS note and scope reveals, divider, progress, saves, theme, and reduced motion',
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
