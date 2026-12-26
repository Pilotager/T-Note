const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchTNote } = require('../helpers/electron.cjs');
const englishProfile = require('../helpers/english-profile.cjs');

async function surfaces(page, selectors) {
  return page.evaluate((selectors) => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    return selectors.map((selector) => {
      const style = getComputedStyle(document.querySelector(selector));
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = style.backgroundColor;
      context.fillRect(0, 0, 1, 1);
      return { alpha: context.getImageData(0, 0, 1, 1).data[3], blur: style.backdropFilter };
    });
  }, selectors);
}

async function checkSidebarAlignment(page) {
  const rows = await page.locator('.railitem[data-scope="all"], .railitem[data-scope="favorites"], .railitem[data-scope="trash"], .rail-shortcut').evaluateAll((items) =>
    items.map((item) => ({
      icon: item.querySelector('svg').getBoundingClientRect().left,
      label: item.querySelector('span').getBoundingClientRect().left,
    })),
  );
  assert.ok(rows.length >= 4);
  for (const row of rows.slice(1)) assert.deepEqual(row, rows[0], 'Sidebar icons and labels must align');
}

async function run() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-glass-'));
  englishProfile(profile);
  let session;
  try {
    session = await launchTNote(profile);
    const page = await session.firstWindow();
    await page.locator('.ed-title').waitFor();
    const media = await page.context().newCDPSession(page);
    const setMedia = (transparency, contrast = 'no-preference', type = 'screen') =>
      media.send('Emulation.setEmulatedMedia', {
        media: type,
        features: [
          { name: 'prefers-reduced-transparency', value: transparency },
          { name: 'prefers-contrast', value: contrast },
        ],
      });
    const nativeAppearance = () => session.evaluate(({ nativeTheme }) => nativeTheme.themeSource);
    await setMedia('no-preference');
    await checkSidebarAlignment(page);
    const [canvas, rail, list, header, body] = await surfaces(page, [
      'body',
      '.rail',
      '.notepane',
      '.editor-shell',
      '.ed-body',
    ]);
    assert.equal(canvas.alpha, 0);
    assert.ok(rail.alpha > 0 && rail.alpha < list.alpha && list.alpha < header.alpha && header.alpha < 255);
    assert.ok(1 - (1 - header.alpha / 255) * (1 - body.alpha / 255) > 0.93);
    assert.equal(await nativeAppearance(), 'dark');

    // Distraction-free mode shifts editor top controls clear of macOS traffic lights.
    await page.getByRole('button', { name: 'Distraction free mode', exact: true }).click();
    await page.locator('.fold-editor.ed-focus-mode').waitFor();
    await page.waitForFunction(() => document.querySelector('.editor-shell').getBoundingClientRect().left < 1);
    const focusLayout = await page.evaluate(() => {
      const modes = document.querySelector('.ed-modes').getBoundingClientRect();
      return {
        buttonLeft: document.querySelector('.ed-top-start button').getBoundingClientRect().left,
        modeOffset: modes.left + modes.width / 2 - window.innerWidth / 2,
      };
    });
    assert.ok(
      focusLayout.buttonLeft >= 84,
      `Expected focus-mode toolbar clear of traffic lights, got ${focusLayout.buttonLeft}px`,
    );
    assert.ok(
      Math.abs(focusLayout.modeOffset) <= 0.5,
      `Expected view controls centered in the window, got ${focusLayout.modeOffset}px offset`,
    );
    await page.getByRole('button', { name: 'Exit distraction free mode', exact: true }).click();
    await page.locator('#workspace-sidebar').waitFor();

    const opened = session.waitForEvent('window');
    await page.getByRole('button', { name: 'Preferences', exact: true }).click();
    const prefs = await opened;
    await prefs.getByRole('button', { name: 'Themes', exact: true }).click();
    await prefs.getByRole('button', { name: 'Light', exact: true }).click();
    await page.locator('.theme-light').waitFor();
    assert.equal(await nativeAppearance(), 'light');
    const prefsMedia = await prefs.context().newCDPSession(prefs);
    await prefsMedia.send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-reduced-transparency', value: 'no-preference' },
        { name: 'prefers-contrast', value: 'no-preference' },
      ],
    });
    const [prefsFrame, prefsRail, prefsSheet] = await surfaces(prefs, [
      '.fp-window',
      '.fp-nav',
      '.fp-content',
    ]);
    assert.equal(prefsFrame.alpha, 0);
    assert.ok(prefsRail.alpha > 0 && prefsRail.alpha < prefsSheet.alpha && prefsSheet.alpha < 255);
    await prefsMedia.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
    });
    assert.equal((await surfaces(prefs, ['.fp-window']))[0].alpha, 255);
    await prefs.getByRole('button', { name: 'Follow macOS', exact: true }).click();
    await prefs.waitForFunction(
      () => document.querySelector('.fp-theme.system')?.getAttribute('aria-pressed') === 'true',
    );
    assert.equal(await nativeAppearance(), 'system');
    await prefs.close();
    await page.bringToFront();
    await page.keyboard.press('Meta+k');
    await page.getByRole('dialog', { name: 'Telescope' }).waitFor();
    const [popover] = await surfaces(page, ['.modal']);
    assert.ok(popover.alpha < 255 && popover.blur === 'none');
    const [backdrop] = await surfaces(page, ['.modal-backdrop']);
    assert.ok(backdrop.blur.includes('blur'), 'background blur is isolated from the moving dialog');
    for (const [transparency, contrast, type] of [
      ['reduce', 'no-preference', 'screen'],
      ['no-preference', 'more', 'screen'],
      ['no-preference', 'no-preference', 'print'],
    ]) {
      await setMedia(transparency, contrast, type);
      if (type === 'screen') await checkSidebarAlignment(page);
      // Existing theme color transitions can still be settling after a media change.
      await page.evaluate(async () => {
        await new Promise(requestAnimationFrame);
        const panes = document.querySelectorAll('body,.desktop,.rail,.notepane,.modal');
        await Promise.all(
          [...panes].flatMap((el) =>
            el
              .getAnimations()
              .filter((a) => a.transitionProperty === 'background-color')
              .map((a) => a.finished.catch(() => {})),
          ),
        );
      });
      for (const surface of await surfaces(page, ['body', '.rail', '.notepane', '.modal']))
        assert.deepEqual(surface, { alpha: 255, blur: 'none' });
    }
    console.log(
      'PASS: workspace and preference glass, reading contrast layer, native theme changes, blurred dialog, accessibility and print fallbacks.',
    );
  } finally {
    await session?.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
