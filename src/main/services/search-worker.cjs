'use strict';
const { workerData, parentPort } = require('node:worker_threads');
const { openLibrary } = require('../storage/library.cjs');
const library = openLibrary(workerData.directory, 'T-Note', true);
parentPort.on('message', ({ id, payload }) => {
  try {
    parentPort.postMessage({ id, value: library.command('note.search', payload) });
  } catch (err) {
    parentPort.postMessage({ id, error: err.message });
  }
});
