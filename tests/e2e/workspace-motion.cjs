// End-to-end animation checks use a disposable macOS library and the actual renderer.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchTNote } = require('../helpers/electron.cjs');
const net = require('node:net');

async function measure(page, before, selector, ms = 480) {
  return page.evaluate(
    async ({ before, selector, ms }) => {
      const trigger = document.querySelector(before);
      if (!trigger) throw Error('No trigger: ' + before);
      trigger.click();
      const started = performance.now(),
        samples = [];
      do {
        await new Promise(requestAnimationFrame);
        const el = document.querySelector(selector);
        if (el) {
          const cs = getComputedStyle(el);
          samples.push({
            time: performance.now() - started,
            opacity: Number(cs.opacity),
            height: el.getBoundingClientRect().height,
            filter: cs.filter,
            transform: cs.transform,
            inert: el.inert,
            backdropOpacity: document.querySelector('.modal-backdrop')
              ? Number(getComputedStyle(document.querySelector('.modal-backdrop')).opacity)
              : null,
          });
        } else samples.push(null);
      } while (performance.now() - started < ms);
      return samples;
    },
    { before, selector, ms },
  );
}
async function nativeMenu(session, label) {
  await session.evaluate(({ Menu }, name) => {
    function find(items) {
      for (const i of items) {
        if (i.label === name) return i;
        const child = i.submenu && find(i.submenu.items);
        if (child) return child;
      }
    }
    const item = find(Menu.getApplicationMenu().items);
    if (!item) throw Error('No native menu: ' + name);
    item.click();
  }, label);
}
async function checkWorkspaceMotion(page, session) {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const modal = await measure(page, '[aria-label="New Notebook"]', '.modal[data-motion="dialog"]');
  assert.ok(
    modal.some((v) => v && v.opacity > 0 && v.opacity < 1 && v.transform !== 'none'),
    'form should fade and move',
  );
  assert.ok(modal.filter(Boolean).every((v) => v.filter === 'none'), 'dialog must not animate blur');
  const settled = modal.find((v) => v?.opacity >= 0.999 && v.backdropOpacity >= 0.999);
  assert.ok(settled && settled.time < 350, 'dialog and backdrop should settle together promptly');
  assert.equal(modal.filter(Boolean).at(-1)?.opacity, 1, JSON.stringify(modal.slice(-3)));
  const closing = await measure(page, '.modal-header button', '.modal-shade');
  assert.ok(
    closing.some((v) => v?.inert),
    'leaving dialog should immediately release focus and hit testing',
  );
  assert.ok(closing.some((v) => v?.backdropOpacity > 0 && v.backdropOpacity < 1));
  assert.equal(closing.at(-1), null);
  await nativeMenu(session, 'Toggle Telescope…');
  await page.getByLabel('Telescope search').waitFor();
  assert.deepEqual(
    await page.locator('.modal').evaluate((e) => [getComputedStyle(e).filter, getComputedStyle(e).transform]),
    ['none', 'none'],
  );
  await page.getByLabel('Telescope search').press('Escape');
  const drop = await measure(page, '[title="Set note status"]', '.ed-menu-status');
  assert.ok(
    drop.some((v) => v && v.height > 0 && v.height < drop.at(-1).height - 1),
    'status options should unfold',
  );
  await page.locator('.ed-menu-status button').first().click();
  await page.waitForFunction(() => !document.querySelector('.ed-menu-status'));
  await page.locator('.ed-add-tag').click();
  const tag = page.locator('.ed-menu-tags button').filter({ hasText: 'Markdown' });
  if (await tag.count()) {
    const tagName = 'Markdown';
    await page.evaluate(() => {
      window.foldTagFrames = [];
      const start = performance.now();
      function tick() {
        const chip = [...document.querySelectorAll('.ed-tag')].find((e) => e.textContent === 'Markdown');
        if (chip) window.foldTagFrames.push(Number(getComputedStyle(chip).opacity));
        if (performance.now() - start < 900) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
    await tag.click();
    await page.waitForFunction(() => window.foldTagFrames.some((n) => n > 0 && n < 1));
    await page.locator('.ed-tag').filter({ hasText: tagName }).waitFor();
  }
  // Test the real help entry, working spotlight target, persistence and completion path.
  await nativeMenu(session, 'Getting Started…');
  const guide = page.getByRole('dialog', { name: 'Getting Started' });
  await guide.waitFor();
  await guide.getByRole('button', { name: 'Show in sidebar' }).click();
  const dock = page.getByRole('region', { name: 'Sidebar getting started' });
  await page.locator('.ed-title').focus();
  await page.mouse.move(690, 300);
  await page.waitForFunction(() => {
    const p = document.querySelector('.guide-dock');
    return (
      p &&
      !p.matches(':focus-within,:hover') &&
      Math.abs(p.getBoundingClientRect().width - (p.parentElement.offsetWidth - 16)) < 1
    );
  });
  const narrow = await dock.evaluate((el) => el.getBoundingClientRect().width);
  await dock.hover();
  await page.waitForFunction(
    (w) => document.querySelector('.guide-dock').getBoundingClientRect().width > w + 10,
    narrow,
  );
  const delay = await dock.evaluate((el) => getComputedStyle(el).transitionDelay);
  assert.ok(delay.includes('0.15s'), 'reference hover waits 150ms before widening');
  await page.mouse.move(690, 300);
  await page.waitForFunction(
    (w) => document.querySelector('.guide-dock').getBoundingClientRect().width <= w + 1,
    narrow,
  );
  await dock.locator('.guide-dock-open').focus();
  await page.waitForFunction(
    (w) => document.querySelector('.guide-dock').getBoundingClientRect().width > w + 10,
    narrow,
  );
  await dock.getByRole('button', { name: 'Collapse activities' }).click();
  await dock.locator('#sidebar-guide-goals').waitFor({ state: 'detached' });
  await dock.getByRole('button', { name: 'Expand activities' }).click();
  await dock.getByRole('button', { name: 'Open a note from the note list' }).click();
  await page.locator('.guide-focus-ring').waitFor();
  await page.locator('.note-row').first().click();
  await dock.locator('.guide-burst').waitFor({ state: 'attached' });
  assert.equal(await dock.locator('.guide-burst > span').count(), 14);
  await dock.locator('.guide-dock-row .done').waitFor({ state: 'detached' });
  await dock.locator('.guide-dock-open').click();
  await guide.getByText('1 of 4 activities').waitFor();
  await guide.getByRole('button', { name: 'Try in workspace' }).click();
  await page.getByRole('button', { name: 'Side-by-side', exact: true }).click();
  await guide.getByText('2 of 4 activities').waitFor();
  await guide.getByRole('button', { name: 'Try in workspace' }).click();
  await page.locator('#note-search').fill('Welcome');
  await guide.getByText('3 of 4 activities').waitFor();
  await guide.getByRole('button', { name: 'Try in workspace' }).click();
  await page.locator('.sidebar-toggle').click();
  await guide.getByText('4 of 4 activities').waitFor();
  await guide.getByRole('button', { name: 'Done', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('.guide'));
  // Validate the actual scene honors OS reduced motion without reloading the app.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('.sidebar-toggle').click();
  await page.getByRole('button', { name: 'New Notebook', exact: true }).click();
  const still = await page
    .locator('.modal')
    .evaluate((e) => [
      getComputedStyle(e).opacity,
      getComputedStyle(e).filter,
      getComputedStyle(e).transform,
    ]);
  assert.equal(still[0], '1');
  assert.equal(still[1], 'none');
  assert.ok(still[2] === 'none' || still[2] === 'matrix(1, 0, 0, 1, 0, 0)');
  await page.locator('.modal-header button').click();
}
async function checkLiveActivity(page, session, dir) {
  const probe = net.createServer();
  const port = await new Promise((resolve, reject) =>
    probe.on('error', reject).listen(0, '127.0.0.1', () => {
      const n = probe.address().port;
      probe.close(() => resolve(n));
    }),
  );
  // The disposable fixture uses an in-process credential codec; the real macOS Keychain is untouched.
  await session.evaluate(({ app, safeStorage }, dir) => {
    if (app.getPath('userData') !== dir) throw Error('Disposable library required');
    safeStorage.isEncryptionAvailable = () => true;
    safeStorage.encryptString = (text) => Buffer.from(text);
    safeStorage.decryptString = (buffer) => buffer.toString();
  }, dir);
  const { url, token } = await page.evaluate(async (port) => {
    await window.fold.service('settings:set', { mcpPort: port, mcpEnabled: true, mcpWritable: true });
    return window.fold.service('mcp:credentials');
  }, port);
  const base = new URL(url).origin,
    headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  try {
    const id = await page.evaluate(
      async () => (await window.fold.load()).notes.find((n) => n.title === 'Welcome to T-Note').id,
    );
    const read = await fetch(base + '/notes/' + encodeURIComponent(id), { headers });
    assert.ok(read.ok);
    await page.waitForFunction(() => document.querySelector('.note-row .agent-flash.read'));
    assert.equal(
      await page
        .locator('.agent-flash.read')
        .first()
        .evaluate((e) => getComputedStyle(e).animationDuration),
      '1.6s',
    );
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.locator('#note-search').fill('');
    await page.locator('.railitem').filter({ hasText: 'All Notes' }).click();
    await page.evaluate(() => {
      window.foldInsertFrames = [];
      const start = performance.now();
      function tick() {
        const n = [...document.querySelectorAll('.note-row')].find((n) =>
          n.textContent.includes('Motion test via API'),
        );
        if (n) window.foldInsertFrames.push(+getComputedStyle(n.closest('.note-motion-row')).opacity);
        if (performance.now() - start < 3000) requestAnimationFrame(tick);
      }
      tick();
    });
    const write = await fetch(base + '/notes', {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: 'Motion test via API', body: 'Motion fixture' }),
    });
    assert.ok(write.ok);
    await page.waitForFunction(
      () =>
        window.foldInsertFrames.some((x) => x > 0 && x < 1) && document.querySelector('.agent-flash.write'),
    );
    await page.locator('.agent-status').click();
    await page
      .locator('#agent-panel')
      .getByRole('button', { name: /Motion test via API/ })
      .click();
    await page.waitForFunction(() => document.querySelector('.ed-title')?.value === 'Motion test via API');
  } finally {
    await page.evaluate(() => window.fold.service('settings:set', { mcpEnabled: false, mcpWritable: false }));
  }
}
async function checkPreferencesMotion(page, session) {
  const win = session.waitForEvent('window', { predicate: (p) => p !== page, timeout: 8000 });
  await nativeMenu(session, 'Preferences…');
  const prefs = await win;
  await session.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((w) => w.webContents.setBackgroundThrottling(false)),
  );
  await prefs.emulateMedia({ reducedMotion: 'no-preference' });
  await prefs.getByRole('button', { name: 'Integrations', exact: true }).click();
  const closed = await measure(prefs, '.fp-accordion-title', '[data-motion="accordion"]');
  assert.ok(
    closed.some((x) => x?.opacity > 0 && x.opacity < 1),
    'provider settings collapse',
  );
  assert.equal(closed.at(-1), null);
  const opened = await measure(prefs, '.fp-accordion-title', '[data-motion="accordion"]');
  assert.ok(
    opened.some((x) => x && x.height < opened.at(-1).height && x.height > 0),
    'provider settings expand',
  );
  await prefs.getByRole('button', { name: 'Preview', exact: true }).click();
  await prefs.getByRole('switch', { name: 'Floating view controls' }).click();
  await prefs.waitForFunction(() => document.querySelector('[aria-label="Floating view controls"]')?.checked);
  await page.waitForFunction(async () => (await window.fold.load()).prefs.floatingViewControls === true);
  await prefs.close();
  await page.bringToFront();
  await page.locator('.ed-title').focus();
  // Keep the hardware pointer outside the editor; other macOS windows can generate
  // additional pointer moves when focus changes. Send one isolated renderer input.
  await page.mouse.move(30, 250);
  await page.locator('.ed-title').dispatchEvent('pointermove', { pointerType: 'mouse', bubbles: true });
  await page.locator('.floating-view-controls').waitFor();
  await page.waitForFunction(() => !document.querySelector('.floating-view-controls'), undefined, {
    polling: 50,
    timeout: 9000,
  });
}
async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-workspace-motion-'));
  require('../helpers/english-profile.cjs')(dir);
  let session;
  try {
    session = await launchTNote(dir, { sourceDir: process.env.T_NOTE_TEST_PROJECT });
    const p = await session.firstWindow();
    await session.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((w) => w.webContents.setBackgroundThrottling(false)),
    );
    p.setDefaultTimeout(6000);
    p.on('pageerror', (e) => console.error(e.message));
    await p.locator('.ed-title').waitFor();
    await p.evaluate(() => document.fonts.ready);
    await checkWorkspaceMotion(p, session);
    await checkLiveActivity(p, session, dir);
    await checkPreferencesMotion(p, session);
    console.log(
      'PASS: workspace overlays, instant Telescope, tag and dropdown motion, accessible exit, guided workspace, live agent state, note-list insert, preference accordion, idle controls and reduced motion.',
    );
  } catch (error) {
    const p = session?.windows()[0];
    if (p) {
      console.error('Last view:', (await p.locator('body').innerText()).slice(-650));
    }
    throw error;
  } finally {
    if (session) await session.close();
    fs.rmSync(dir, { force: true, recursive: true });
  }
}
module.exports = { checkWorkspaceMotion };
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
