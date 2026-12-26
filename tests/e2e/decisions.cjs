'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { launchTNote } = require('../helpers/electron.cjs');
const { openLibrary } = require('../../src/main/storage/library.cjs');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-decisions-'));
  const lib = openLibrary(dir);
  const block = '```decision\nKeep the old API?\n- [ ] Yes\n- [ ] No\n```';
  const long = 'Long line. '.repeat(50).concat('\n').repeat(105) + '\n# Choice\n\n' + block;
  lib.command('prefs.set', { key: 'language', value: 'en' });
  lib.command('note.create', { id: 'long', title: 'Long note', body: long, updatedAt: 1 });
  lib.command('note.create', {
    id: 'plan',
    title: 'Implementation plan',
    body: '- [ ] Ship\n\n' + block,
    updatedAt: 2,
  });
  lib.close();
  const app = await launchTNote(dir);
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(6500);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const mode = (v) => page.locator('.ed-modes [data-view="' + v + '"]').click();
    const button = (name) => page.getByRole('button', { name, exact: true });
    const read = (id) =>
      page.evaluate(async (id) => {
        await window.fold.system('flush');
        return (await window.fold.command('note.get', { id })).body;
      }, id);
    await mode('split');
    await page.keyboard.press('Meta+k');
    await page.getByLabel('Telescope search').fill('> Insert decision');
    await page.getByLabel('Telescope search').press('Enter');
    await page.getByLabel('Question', { exact: true }).fill('Which <cache>?');
    const options = page.getByLabel('Options, one per line');
    await options.fill('Local\nLocal');
    assert.equal(await button('Insert').isDisabled(), true);
    await options.fill('Local\nRemote');
    await button('Insert').click();
    await button('Pending decisions · 2').waitFor();
    const first = page.locator('.ed-decision').filter({ hasText: 'Which <cache>?' });
    await first.getByLabel('Local').check();
    await first.getByLabel('Remote').check();
    assert.equal(await first.getByLabel('Local').isChecked(), false);
    await first.getByLabel('Decision reason').fill('Shared by "all" <clients>');
    await first.getByText('Confirm choice').click();
    await button('Pending decisions · 1').waitFor();
    assert.match(await read('plan'), /- \[ \] Local\n- \[x\] Remote\nReason: Shared by "all" <clients>/);
    const tasks = await page.evaluate(() => window.fold.command('task.list'));
    assert.deepEqual(
      tasks.map((t) => t.text),
      ['Ship'],
    );
    await page.reload();
    await mode('preview');
    assert.equal(await first.getByLabel('Remote').isChecked(), true);
    assert.equal(await first.getByLabel('Decision reason').inputValue(), 'Shared by "all" <clients>');
    await first.getByText('Reopen').click();
    await button('Pending decisions · 2').waitFor();
    assert.ok(!(await read('plan')).includes('Reason:'));
    await page.locator('[data-note-id=long]').click();
    await mode('preview');
    await button('Pending decisions · 1').click();
    await page.getByRole('radio', { name: 'Yes' }).check();
    await button('Confirm choice').click();
    await page.locator('.decision-count').waitFor({state:'detached'});
    assert.equal(await read('long'), long.replace('[ ] Yes', '[x] Yes'));
    await page.locator('[data-note-id=plan]').click();
    await mode('edit');
    await page.locator('.cm-content').focus();
    await page.keyboard.press('Meta+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/decision');
    await page.locator('.cm-tooltip-autocomplete li').filter({ hasText: 'Decision' }).click();
    await page.getByLabel('Question', { exact: true }).fill('Priority?');
    await options.fill('High\nLow');
    await button('Insert').click();
    assert.doesNotMatch(await read('plan'), /\/decision/);
    await mode('preview');
    await button('Pending decisions · 3').waitFor();
    assert.deepEqual(errors, []);
    console.log(
      'PASS decision insertion, exclusive choices, reasons, reopening, task isolation and chunked preview',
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
