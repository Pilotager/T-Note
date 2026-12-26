'use strict';
const fs = require('node:fs');
const path = require('node:path');
const labels = require('../../shared/usage.cjs');
const { atomicFile } = require('./sync.cjs');
const { dateKey } = require('../../shared/markdown-tools.cjs');

// One process owns counters across windows. This file stays outside the library,
// backups and sync. Only enum keys and daily totals ever reach disk.
function createUsage(directory, now = () => new Date()) {
  const file = path.join(directory, 'feature-counts.json');
  let days = null;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && typeof data === 'object' && !Array.isArray(data)) days = data;
  } catch {}
  function prune() {
    if (!days) return;
    const today = now(),
      start = new Date(today);
    start.setDate(start.getDate() - 29);
    const first = dateKey(start),
      last = dateKey(today);
    for (const key of Object.keys(days)) if (key < first || key > last) delete days[key];
  }
  function report() {
    prune();
    const counts = Object.fromEntries(Object.keys(labels).map((key) => [key, 0]));
    for (const day of Object.values(days || {}))
      for (const key of Object.keys(counts)) if (Number.isSafeInteger(day?.[key])) counts[key] += day[key];
    return { enabled: days !== null, counts };
  }
  if (days) {
    try {
      prune();
      atomicFile(file, days);
    } catch {}
  }
  return {
    report,
    enable(value) {
      if (value) {
        atomicFile(file, days || {});
        days ??= {};
      } else {
        fs.rmSync(file, { force: true });
        days = null;
      }
      return report();
    },
    count(key) {
      if (!days || typeof key !== 'string' || !Object.hasOwn(labels, key)) return;
      try {
        prune();
        const entry = (days[dateKey(now())] ??= {});
        entry[key] = (entry[key] || 0) + 1;
        atomicFile(file, days);
      } catch {} // Optional measurement cannot interrupt an edit.
    },
  };
}
module.exports = { createUsage };
