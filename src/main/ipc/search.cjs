'use strict';
const { Worker } = require('node:worker_threads');
const path = require('node:path');
function createSearch(directory, library) {
  let worker,
    seq = 0,
    busy = false;
  const cache = new Map(),
    queue = new Map();
  let active;
  function drain() {
    if (busy || !queue.size) return;
    const [sender, job] = queue.entries().next().value;
    queue.delete(sender);
    busy = true;
    active = job;
    if (!worker) {
      const file = path.join(__dirname, __dirname.endsWith('/ipc') ? '../services' : '', 'search-worker.cjs');
      worker = new Worker(file, { workerData: { directory }, execArgv: [] });
      worker.on('message', ({ id, error, value }) => {
        if (id !== active?.id) return;
        if (error) active.reject(Error(error));
        else {
          if (active.key.length < 16384) {
            cache.set(active.key, value);
            if (cache.size > 24) cache.delete(cache.keys().next().value);
          }
          active.resolve(value);
        }
        active = null;
        busy = false;
        worker.unref();
        drain();
      });
      worker.on('error', (err) => {
        active?.reject(err);
        active = null;
        worker = null;
        busy = false;
        drain();
      });
    }
    worker.ref();
    worker.postMessage({ id: job.id, name: job.name, payload: job.payload });
  }
  return (senderId, payload, name = 'note.search') => {
    const sender = senderId + ':' + name;
    const key = library.mutationSeq() + ':' + name + ':' + JSON.stringify(payload);
    if (cache.has(key)) return cache.get(key);
    return new Promise((resolve, reject) => {
      queue.get(sender)?.resolve([]);
      queue.set(sender, { id: ++seq, name, payload, key, resolve, reject });
      drain();
    });
  };
}
module.exports = { createSearch };
