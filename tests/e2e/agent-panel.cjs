'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const assert = require('node:assert/strict');
const { launchTNote } = require('../helpers/electron.cjs');
const { openLibrary } = require('../../src/main/storage/library.cjs');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-agents-'));
  const lib = openLibrary(dir);
  lib.command('prefs.set', { key: 'language', value: 'en' });
  const book = lib.command('book.create', { name: 'Travel planner' });
  const plan = lib.command('note.create', {
    title: 'Release plan',
    bookId: book.id,
    body: '# Scope\nKeep offline support.\n\n## Work\nInitial\n\n## Choice\n```decision\nWhich cache?\n- [ ] Local\n- [ ] Remote\n```',
  });
  const other = lib.command('note.create', { title: 'Other change', body: 'Original' });
  lib.close();
  const app = await launchTNote(dir);
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('.ed-title').waitFor();
    const s = net.createServer();
    const port = await new Promise((resolve, reject) =>
      s.on('error', reject).listen(0, '127.0.0.1', () => {
        const port = s.address().port;
        s.close(() => resolve(port));
      }),
    );
    const { url, token } = await page.evaluate(async (port) => {
      await window.fold.service('settings:set', { mcpPort: port, mcpEnabled: true, mcpWritable: true });
      return window.fold.service('mcp:credentials');
    }, port);
    const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
    const rpc = (method, params, key) =>
      fetch(url, {
        method: 'POST',
        headers: key ? { ...headers, 'mcp-session-id': key } : headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
    const connect = async () =>
      (await rpc('initialize', { clientInfo: { name: 'Codex' } })).headers.get('mcp-session-id');
    const first = await connect(),
      second = await connect();
    assert.ok(first && second && first !== second);
    const tool = async (key, name, args) => {
      const r = await (await rpc('tools/call', { name, arguments: args }, key)).json();
      assert.ok(!r.result.isError, r.result.content[0].text);
    };
    await tool(first, 'get_section', { id: plan.id, heading: 'Scope' });
    await tool(first, 'update_section', {
      id: plan.id,
      heading: 'Work',
      expectedVersion: plan.version,
      content: '- [x] Prepare\n- [ ] Publish\n',
    });
    await tool(second, 'patch_note', { id: other.id, find: 'Original', replace: 'New value' });
    await page.locator('.agent-status').click();
    const panel = page.locator('#agent-panel');
    await panel.getByText('To review · 2').waitFor();
    assert.equal(await panel.locator('.agent-session').count(), 2);
    assert.equal(await panel.locator('header .live').count(), 2);
    const project = panel.locator('.agent-project').filter({ hasText: 'Travel planner' });
    assert.equal(await project.locator('.agent-event').count(), 2);
    await project.getByText('1/2').waitFor();
    await project.getByText('Updated section · L4').click();
    await page.waitForFunction(() => {
      const v = document.querySelector('.cm-content')?.cmTile.view;
      return v && v.state.doc.lineAt(v.state.selection.main.head).number === 4;
    });
    await project.getByText('Review', { exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Review AI Changes' });
    await dialog.locator('ins').filter({ hasText: 'Publish' }).waitFor();
    await dialog.getByText('Accept all').click();
    await panel.getByText('To review · 1').waitFor();
    await page.keyboard.press('Escape');
    await project.locator('.agent-decide').click();
    await page.getByRole('radio', { name: 'Local' }).check();
    await page.getByText('Confirm choice').click();
    await project.locator('.agent-decide').waitFor({ state: 'detached' });
    await fetch(url, { method: 'DELETE', headers: { ...headers, 'mcp-session-id': first } });
    await page.waitForFunction(() => document.querySelectorAll('.agent-session .live').length === 1);
    await panel.getByText('History', { exact: true }).click();
    await page.getByRole('dialog', { name: 'Agent Activity' }).waitFor();
    await page.locator('.picker-items button').filter({ hasText: 'Other change' }).click();
    await page.waitForFunction(() => document.querySelector('.ed-title')?.value === 'Other change');
    assert.deepEqual(errors, []);
    console.log(
      'PASS independent agent sessions, project groups, anchors, task & decision counts, targeted review and history',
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
