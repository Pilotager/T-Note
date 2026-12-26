'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { openLibrary } = require('../storage/library.cjs');
const { archiveSnapshot } = require('./snapshots.cjs');
const { userDir, profileName, target } = workerData;
const library = openLibrary(userDir, profileName, true);
try {
  const result = library.transaction(() => {
    const token = library.backupToken();
    const manifest = archiveSnapshot(target, library.backupRows());
    return { token, manifest };
  });
  parentPort.postMessage(result);
} finally {
  library.close();
}
