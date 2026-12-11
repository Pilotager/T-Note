const assert = require('node:assert/strict');

async function checkWindowDragRegions(page) {
  async function checkHeader(selector = '.ed-top') {
    const frames = await page.evaluate(async (selector) => {
      const frames = [];
      const started = performance.now();
      do {
        await new Promise(requestAnimationFrame);
        const header = document.querySelector(selector);
        const transformed = [];
        for (let el = header; el; el = el.parentElement) {
          if (getComputedStyle(el).transform !== 'none') transformed.push(el.className);
        }
        frames.push({
          region: header && getComputedStyle(header).getPropertyValue('app-region'),
          transformed,
          controls: [...(header?.querySelectorAll('button') || [])].map(
            (el) => getComputedStyle(el).getPropertyValue('app-region'),
          ),
        });
      } while (performance.now() - started < 250);
      return frames;
    }, selector);
    for (const frame of frames) {
      assert.equal(frame.region, 'drag', selector + ' must allow native window dragging');
      assert.deepEqual(frame.transformed, [], 'Drag regions must use stable layout coordinates');
      assert.ok(frame.controls.every((region) => region === 'no-drag'), 'Controls must remain clickable');
    }
  }

  // Sample while the panes are exiting, when layout projection used to leave stale exclusions.
  await page.getByRole('button', { name: 'Distraction free mode', exact: true }).click();
  await checkHeader();
  await page.locator('.notepane').waitFor({ state: 'detached' });
  assert.ok(
    (await page.locator('.ed-top button').first().boundingBox()).x >= 84,
    'Focus controls must clear the native traffic lights',
  );

  await page.keyboard.press('Meta+t');
  await page.locator('.editor-tabs').waitFor();
  await checkHeader('.editor-tabs');
  const tabs = await page.locator('.editor-tabs').evaluate((el) => ({
    strip: getComputedStyle(el.querySelector('.editor-tabs-strip')).getPropertyValue('app-region'),
    tab: getComputedStyle(el.querySelector('.editor-tab')).getPropertyValue('app-region'),
    first: el.querySelector('.editor-tab').getBoundingClientRect().toJSON(),
  }));
  assert.equal(tabs.strip, 'drag', 'Empty tab-strip space must be draggable');
  assert.equal(tabs.tab, 'no-drag', 'Tab selection must remain clickable');
  assert.ok(tabs.first.x >= 84 && tabs.first.y >= 8, 'Tabs must clear the native traffic lights');
  await checkHeader();
  await page.getByRole('button', { name: 'Exit distraction free mode', exact: true }).click();
  await checkHeader('.editor-tabs');
  await page.locator('.notepane').waitFor();
  await page.locator('.editor-tab-close').click();
  await page.locator('.editor-tabs').waitFor({ state: 'detached' });

  // Batch selection needs a full-width title bar even though its content is centered.
  await page.locator('.note-row').first().click();
  await page.locator('.note-row').nth(1).click({ modifiers: ['Meta'] });
  await page.locator('.selection-tools').waitFor();
  await checkHeader('.selection-tools > .macbar');
  const batch = await page.evaluate(() => {
    const editor = document.querySelector('.editor-shell').getBoundingClientRect();
    const header = document.querySelector('.selection-tools > .macbar').getBoundingClientRect();
    return { width: header.width - editor.width, x: header.x - editor.x, y: header.y - editor.y };
  });
  assert.deepEqual(batch, { width: 0, x: 0, y: 0 });
  await page.locator('.note-row').first().click();

  // An empty scope uses a separate header component in distraction-free mode.
  await page.locator('[data-scope="trash"]').click();
  await page.locator('.fold-editor.empty').waitFor();
  await page.keyboard.press('Meta+Shift+d');
  await page.locator('.ed-empty-top').waitFor();
  await checkHeader('.ed-empty-top');
  await page.getByRole('button', { name: 'Exit distraction free mode', exact: true }).click();
  await page.locator('[data-scope="all"]').click();
  await page.locator('.ed-title').waitFor();
}

module.exports = { checkWindowDragRegions };
