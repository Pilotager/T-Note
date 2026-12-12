'use strict';
const { openLibrary } = require('../src/main/storage/library.cjs');
const { launchTNote } = require('../tests/helpers/electron.cjs');
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
function measure(fn) {
  const samples = [];
  for (let i = 0; i < 9; i++) {
    const t = performance.now();
    fn();
    if (i > 1) samples.push(performance.now() - t);
  }
  return +samples.sort((a, b) => a - b)[3].toFixed(2);
}
async function run(size) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-perf-'));
  let lib, app;
  try {
    lib = openLibrary(dir);
    lib.command('prefs.set', { key: 'language', value: 'en' });
    const start = performance.now();
    const body =
      '本周梳理服务边界、数据库迁移、接口参数和文档版本。本次调整需要回顾请求耗时和客户端事件。\n\n'.repeat(
        14,
      );
    for (let start = 0; start < size; start += 500) {
      lib.transaction(() => {
        for (let i = start; i < Math.min(size, start + 500); i++) {
          lib.command('note.create', {
            id: 'n' + i,
            title: 'Note ' + i,
            body: body + (i === 1234 ? '知识库 智能 搜索' : ''),
            updatedAt: 1000000000000 + i,
          });
        }
      });
    }
    console.log(
      JSON.stringify({
        notes: size,
        seedMs: Math.round(performance.now() - start),
        catalogMs: measure(() => lib.loadCatalog()),
        shortMs: measure(() => assert.equal(lib.command('note.search', { query: '知识' })[0].id, 'n1234')),
        trigramMs: measure(() =>
          assert.equal(lib.command('note.search', { query: '知识库' })[0].id, 'n1234'),
        ),
      }),
    );
    lib.close();
    lib = null;
    const boot = performance.now();
    app = await launchTNote(dir, { timeout: 30000 });
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
    );
    await page.locator('.cm-content[contenteditable=true]').waitFor();
    const startupMs = Math.round(performance.now() - boot);
    const rows = await page.locator('.note-row').count();
    assert.ok(rows < 100);
    const stats = await page.evaluate(async () => {
      function frame() {
        return new Promise(requestAnimationFrame);
      }
      async function wait(fn) {
        const start = performance.now();
        while (!fn()) {
          if (performance.now() - start > 7000) throw Error('Timed out');
          await frame();
        }
      }
      const start = performance.now();
      const input = document.querySelector('#note-search');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '知识');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(() => document.querySelector('[data-note-id="n1234"]'));
      const searchMs = Math.round(performance.now() - start);
      await wait(
        () =>
          document.querySelector('.ed-title')?.value === 'Note 1234' && document.querySelector('.cm-content'),
      );
      input.parentNode.querySelector('[title="Clear"]').click();
      await wait(() => document.querySelectorAll('.note-row').length >= 5);
      const heap = performance.memory?.usedJSHeapSize;
      const switches = [];
      for (let i = 0; i < 35; i++) {
        const next = document.querySelectorAll('.note-row')[i % 5];
        const time = performance.now(),
          title = 'Note ' + next.dataset.noteId.slice(1);
        next.click();
        await wait(
          () => document.querySelector('.ed-title')?.value === title && document.querySelector('.cm-content'),
        );
        switches.push(performance.now() - time);
      }
      switches.sort((a, b) => a - b);
      return {
        searchMs,
        switchP50: Math.round(switches[17]),
        switchP95: Math.round(switches[33]),
        heapDeltaMiB: Math.round((performance.memory?.usedJSHeapSize - heap) / 1048576),
      };
    });
    console.log(JSON.stringify({ notes: size, startupMs, rows, ...stats }));
  } finally {
    lib?.close();
    if (app) await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
(async () => {
  for (const size of [10000, 50000]) await run(size);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
