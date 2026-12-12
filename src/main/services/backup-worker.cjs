'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { openLibrary } = require('../storage/library.cjs');
const { atomicFile } = require('./sync.cjs');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { userDir, profileName, target, previous } = workerData;
const library = openLibrary(userDir, profileName, true);
try {
  const snapshot = library.dump();
  const serialized = JSON.stringify(snapshot);
  const digest = crypto.createHash('sha256').update(serialized).digest('hex');
  if (previous !== digest || !fs.existsSync(target)) {
    require('./snapshots.cjs').archiveSnapshot(target, snapshot);
    atomicFile(target, serialized);
  }
  parentPort.postMessage({ digest });
} finally {
  library.close();
}
