'use strict';

const path = require('node:path');
const { _electron } = require('playwright-core');

const repoRoot = path.resolve(__dirname, '../..');

function silencePage(page) {
  if (!page || page.__tnoteSilenced) return page;
  page.__tnoteSilenced = true;
  page.bringToFront = async () => {};
  return page;
}

async function launchTNote(userDataDir, { sourceDir, timeout, env } = {}) {
  const executablePath = process.env.T_NOTE_APP;
  const headless = (env?.T_NOTE_HEADLESS ?? process.env.T_NOTE_HEADLESS ?? '1') === '1';
  const app = await _electron.launch({
    ...(executablePath ? { executablePath, args: [] } : { args: [sourceDir || repoRoot] }),
    env: {
      ...process.env,
      T_NOTE_HEADLESS: headless ? '1' : '0',
      ...env,
      T_NOTE_USER_DATA: userDataDir,
    },
    ...(timeout !== undefined ? { timeout } : {}),
  });
  if (headless) {
    app.on('window', silencePage);
    app.windows().forEach(silencePage);
    const origFirstWindow = app.firstWindow.bind(app);
    app.firstWindow = async (...args) => silencePage(await origFirstWindow(...args));
  }
  return app;
}

module.exports = { launchTNote, repoRoot };
