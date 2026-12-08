'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

async function loadHelpers() {
  return import(pathToFileURL(path.resolve(__dirname, '../../src/renderer/features/editor/preview-metadata.js')).href);
}

test('formatMetadataDateTime and parseMetadataDateTime round-trip local timestamps', async () => {
  const { formatMetadataDateTime, parseMetadataDateTime } = await loadHelpers();
  const ts = new Date(2026, 11, 3, 21, 39, 9).getTime();
  assert.equal(formatMetadataDateTime(ts), '2026-12-03 21:39:09');
  assert.equal(parseMetadataDateTime('2026-12-03 21:39:09'), ts);
  assert.equal(parseMetadataDateTime('2026/12/3 21:39:09'), ts);
  assert.equal(parseMetadataDateTime('2026-12-03 21:39'), new Date(2026, 11, 3, 21, 39, 0).getTime());
  assert.equal(parseMetadataDateTime('2026-12-03'), new Date(2026, 11, 3, 0, 0, 0).getTime());
});

test('parseMetadataDateTime rejects empty and impossible calendar dates', async () => {
  const { formatMetadataDateTime, parseMetadataDateTime } = await loadHelpers();
  assert.equal(formatMetadataDateTime(Number.NaN), '');
  assert.ok(Number.isNaN(parseMetadataDateTime('')));
  assert.ok(Number.isNaN(parseMetadataDateTime('2026-02-31 12:00:00')));
  assert.ok(Number.isNaN(parseMetadataDateTime('2026-13-01 00:00:00')));
  assert.ok(Number.isNaN(parseMetadataDateTime('2026-12-03 25:00:00')));
  assert.ok(Number.isNaN(parseMetadataDateTime('not a date')));
});
