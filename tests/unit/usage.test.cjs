const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { createUsage } = require('../../src/main/services/usage.cjs');
test('local feature counts require opt-in, expire by calendar day and are erased when disabled', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tnote-counts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let now = new Date(2026, 0, 1);
  const usage = createUsage(dir, () => now);
  usage.count('daily');
  assert.deepEqual(fs.readdirSync(dir), []);
  usage.enable(true);
  usage.count('daily');
  usage.count('private note text');
  usage.count('__proto__');
  const file = path.join(dir, 'feature-counts.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { '2026-01-01': { daily: 1 } });
  now = new Date(2026, 0, 30);
  const next = createUsage(dir, () => now);
  next.count('image');
  assert.equal(next.report().counts.daily, 1);
  now = new Date(2026, 0, 31);
  assert.equal(next.report().counts.daily, 0);
  assert.equal(next.report().counts.image, 1);
  next.enable(false);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal(next.report().enabled, false);
});
