const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { launchTNote } = require('../helpers/electron.cjs');
const { openLibrary } = require('../../src/main/storage/library.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tnote-deep-'));
async function main() {
  const lib = openLibrary(dir);
  lib.command('prefs.set', { key: 'language', value: 'en' });
  const long = Array.from(
    { length: 1500 },
    (_, i) =>
      '## Section ' +
      i +
      '\n\n' +
      'Project milestones and implementation details are recorded here. '.repeat(2) +
      '\n\n- [ ] Decide on product ' +
      i +
      '\n\n',
  ).join('');
  lib.command('note.create', { id: 'other', title: '技术方案', body: 'other\n\n- [ ] test' });
  lib.command('note.create', { id: 'long', title: 'Long', body: long });
  lib.close();
  const app = await launchTNote(dir, { timeout: 10000 });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(5500);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') console.log('error', m.text().slice(0, 180));
    });
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
    );
    await page.locator('.cm-content').waitFor();
    await page.locator('[data-view="split"]').first().click();
    await page.waitForFunction(() => document.querySelectorAll('.preview-chunk').length > 1);
    await page.waitForTimeout(400);
    await page.locator('.cm-content').focus();
    await page.evaluate(() => {
      window.times = [];
      window.running = true;
      let last = performance.now();
      function tick() {
        if (!window.running) return;
        const t = performance.now();
        window.times.push(t - last);
        last = t;
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
    await page.keyboard.type('abcdefg1234567890hiJKLmno', { delay: 34 });
    await page.waitForTimeout(650);
    const frames = await page.evaluate(() => {
      window.running = false;
      return window.times.slice(1).sort((a, b) => a - b);
    });
    console.log('Frame p95', frames[Math.floor(frames.length * 0.95)], 'max', frames.at(-1));
    assert.ok((await page.locator('.preview-chunk').first().textContent()).includes('abcdefg'));
    const moves = await page.evaluate(async () => {
      const s = document.querySelector('.cm-scroller'),
        p = document.querySelector('.ed-preview-scroll');
      let last = p.scrollTop,
        count = 0;
      s.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 12 }));
      for (let i = 0; i < 40; i++) {
        await new Promise(requestAnimationFrame);
        s.scrollTop += 23;
        if (p.scrollTop !== last) {
          count++;
          last = p.scrollTop;
        }
      }
      return count;
    });
    console.log('Scroll updates', moves);
    assert.ok(moves >= 30);
    await page.locator('[data-view="edit"]').first().click();
    await page.locator('[data-note-id="other"]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open in New Tab' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.editor-tab').length === 2);
    await page.locator('#note-search').fill('jsfa');
    await page.waitForFunction(
      () =>
        document.querySelector('.note-row')?.dataset.noteId === 'other' &&
        document.querySelector('.relevance-chip'),
    );
    await page.locator('#note-search').fill('');
    assert.equal(await page.getByRole('button', { name: 'Task Center', exact: true }).count(),0);
    await page.keyboard.press('Meta+Control+t');
    await page.locator('.work-row input[aria-label="test"]').click();
    await page.waitForFunction(async () =>
      (await window.fold.command('note.get', { id: 'other' })).body.includes('[x]'),
    );
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.modal-shade'));
    await page.keyboard.press('Meta+Control+d');
    await page.waitForFunction(() => /^\d{4}-\d\d-\d\d$/.test(document.querySelector('.ed-title')?.value));
    async function capture() {
      const got = app.waitForEvent('window');
      await page.evaluate(() => window.fold.system('openQuickCapture'));
      const w = await got;
      await w.locator('.qc-textarea').waitFor();
      return w;
    }
    const w = await capture();
    await w.locator('.qc-textarea').fill('unsaved work');
    const closed = w.waitForEvent('close');
    await w.keyboard.press('Escape').catch(() => {});
    await closed;
    const recovered = await capture();
    assert.equal(await recovered.locator('.qc-textarea').inputValue(), 'unsaved work');
    await recovered.close();
    await page.evaluate(async (dir) => {
      await window.fold.service('settings:set', { backupDirectory: dir });
      await window.fold.service('backup:run');
    }, dir);
    assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 'T-Note-backup.json'), 'utf8')).notes.length >= 3);
    assert.deepEqual(errors, []);
    console.log('PASS deep workflows');
  } finally {
    await app.close();
  }
}
main()
  .then(require('./restore-workspaces.cjs'))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => fs.rmSync(dir, { recursive: true, force: true }));
