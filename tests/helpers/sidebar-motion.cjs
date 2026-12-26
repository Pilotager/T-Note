const assert = require('node:assert/strict');

async function checkSidebarMotion(page) {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.pane-slot,.rail-navigation')].every(
      (el) => getComputedStyle(el).opacity === '1' && getComputedStyle(el).transform === 'none',
    ),
  );
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  for (const opening of [false, true]) {
    const samples = await page.evaluate(async () => {
      const toggle = document.querySelector('.sidebar-toggle');
      const list = document.querySelector('.notepane');
      const editor = document.querySelector('.editor-shell');
      const sample = () => {
        const slot = document.getElementById('workspace-sidebar')?.parentElement;
        return {
          list: list.getBoundingClientRect().left,
          width: list.getBoundingClientRect().width,
          editor: editor.getBoundingClientRect().left,
          inset: toggle.getBoundingClientRect().left - list.getBoundingClientRect().left,
          opacity: slot ? Number(getComputedStyle(slot).opacity) : 0,
        };
      };
      const samples = [sample()];
      toggle.click();
      const start = performance.now();
      do {
        await new Promise(requestAnimationFrame);
        samples.push(sample());
      } while (performance.now() - start < 650);
      return samples;
    });
    const first = samples[0],
      last = samples.at(-1);
    assert.ok(opening ? last.list > first.list + 100 : first.list > last.list + 100);
    assert.ok(
      samples.some(
        (s) => s.list > Math.min(first.list, last.list) + 2 && s.list < Math.max(first.list, last.list) - 2,
      ),
      'Note list should travel between positions',
    );
    assert.ok(
      samples.some((s) => s.opacity > 0.02 && s.opacity < 0.98),
      'Sidebar should fade',
    );
    assert.ok(
      samples.some((s) => s.inset > 7 && s.inset < 81),
      'Traffic-light inset should transition',
    );
    for (const s of samples) {
      assert.ok(Math.abs(s.width - first.width) < 1, 'Note list width must remain constant');
      assert.ok(
        Math.abs(s.editor - s.list - (first.editor - first.list)) < 1,
        'Editor and list should travel together',
      );
      assert.ok(
        s.list >= Math.min(first.list, last.list) - 1 && s.list <= Math.max(first.list, last.list) + 1,
        'No overshoot',
      );
    }
    assert.equal(last.opacity, opening ? 1 : 0);
    assert.ok(Math.abs(last.inset - (opening ? 6 : 82)) < 0.5);
  }
  // Read performance counters separately: sampling a transformed child's bounds
  // every frame forces geometry updates and changes the workload being measured.
  for (let i = 0; i < 2; i++) {
    const before = await cdp.send('Performance.getMetrics');
    await page.evaluate(async () => {
      document.querySelector('.sidebar-toggle').click();
      await new Promise((resolve) => setTimeout(resolve, 550));
    });
    const after = await cdp.send('Performance.getMetrics');
    const layouts = (metrics) => metrics.metrics.find((m) => m.name === 'LayoutCount').value;
    const count = layouts(after) - layouts(before);
    assert.ok(count < 20, 'Sidebar toggle must not relayout the header every frame: ' + count);
  }
  const toggle = page.getByRole('button', { name: 'Toggle Sidebar', exact: true });
  // Reverse a close before its exit animation finishes, then use the same toggle again.
  await page.evaluate(async () => {
    const button = document.querySelector('.sidebar-toggle');
    for (let i = 0; i < 3; i++) {
      button.click();
      await new Promise((r) => setTimeout(r, 55));
    }
  });
  await page.waitForFunction(() => !document.getElementById('workspace-sidebar'));
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await toggle.click();
  await page.waitForFunction(
    () => document.querySelector('.sidebar-toggle').getAttribute('aria-expanded') === 'true',
  );
  const reduced = await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const rail = document.getElementById('workspace-sidebar');
    return {
      opacity: +getComputedStyle(rail.parentElement).opacity,
      list: document.querySelector('.notepane').getBoundingClientRect().left,
      width: rail.getBoundingClientRect().width,
      inset: getComputedStyle(document.querySelector('.list-top')).paddingLeft,
    };
  });
  assert.equal(reduced.opacity, 1);
  assert.ok(Math.abs(reduced.list - reduced.width - 1) < 1);
  assert.equal(reduced.inset, '6px');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await checkNavigationGroups(page);
  await cdp.detach();
}

async function checkNavigationGroups(page) {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const status = page.locator('.section-name[aria-controls="rail-group-status"]');
  if (await status.getAttribute('aria-expanded') === 'false') {
    await status.click();
    await page.waitForFunction(() => {
      const node = document.getElementById('rail-group-status');
      return node && getComputedStyle(node).opacity === '1' && node.getBoundingClientRect().height > 50;
    });
  }
  for (const group of ['books', 'status', 'tags']) {
    for (const opening of [false, true]) {
      const samples = await page.evaluate(async (group) => {
        const id = 'rail-group-' + group;
        const button = document.querySelector('.section-name[aria-controls="' + id + '"]');
        const list = document.querySelector('.notepane').getBoundingClientRect().left;
        const frames = [];
        button.click();
        const started = performance.now();
        do {
          await new Promise(requestAnimationFrame);
          const el = document.getElementById(id);
          frames.push({
            height: el?.getBoundingClientRect().height || 0,
            opacity: el ? Number(getComputedStyle(el).opacity) : 0,
            inert: el?.inert,
            trash: document.querySelector('[data-scope="trash"]').getBoundingClientRect().top,
            list: document.querySelector('.notepane').getBoundingClientRect().left - list,
          });
        } while (performance.now() - started < 400);
        return frames;
      }, group);
      const min = Math.min(...samples.map((s) => s.height)), max = Math.max(...samples.map((s) => s.height));
      assert.ok(max - min > 10, group + ' must expand and collapse: ' + JSON.stringify(samples.slice(0, 3)));
      assert.ok(samples.some((s) => s.height > min + 1 && s.height < max - 1), group + ' needs intermediate heights');
      assert.ok(samples.every((s) => Math.abs(s.list) < 0.5), 'Navigation groups must not move the editor panes');
      assert.ok(samples.some((s) => s.opacity > 0 && s.opacity < 1), group + ' should fade with its height');
      if (!opening) assert.ok(samples.some((s) => s.inert), 'Closing groups must stop accepting input');
      assert.equal(samples.at(-1).opacity, opening ? 1 : 0);
    }
  }
  const button = page.locator('.section-name[aria-controls="rail-group-status"]');
  await page.evaluate(async () => {
    const button = document.querySelector('.section-name[aria-controls="rail-group-status"]');
    for (let i = 0; i < 3; i++) {
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 45));
    }
  });
  await page.locator('#rail-group-status').waitFor({ state: 'detached' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await button.click();
  const state = await page.locator('#rail-group-status').evaluate(async (el) => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return { opacity: getComputedStyle(el).opacity, height: el.getBoundingClientRect().height, inert: el.inert };
  });
  assert.equal(state.opacity, '1');
  assert.ok(state.height > 50 && !state.inert);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
}
module.exports = { checkSidebarMotion, checkNavigationGroups };
