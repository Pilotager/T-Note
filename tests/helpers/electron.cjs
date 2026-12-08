'use strict';

const path = require('node:path');
const { _electron } = require('playwright-core');

const repoRoot = path.resolve(__dirname, '../..');

function launchTNote(userDataDir, { sourceDir, timeout, env } = {}) {
  const executablePath = process.env.T_NOTE_APP;
  return _electron.launch({
    ...(executablePath ? { executablePath, args: [] } : { args: [sourceDir || repoRoot] }),
    env: { ...process.env, ...env, T_NOTE_USER_DATA: userDataDir },
    ...(timeout !== undefined ? { timeout } : {}),
  });
}

module.exports = { launchTNote, repoRoot };
