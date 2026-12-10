'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openLibrary } = require('../../src/main/storage/library.cjs');
const { resolveImageData } = require('../../src/main/ipc/image-io.cjs');
const { extractHtmlMetadata, importNotes } = require('../../src/main/exchange/index.cjs');
const { startServer } = require('../../src/main/services/http.cjs');
const { resetSyncCheckpoint, diagnoseEndpoints } = require('../../src/main/services/sync.cjs');
const { loadPlugin } = require('../../src/main/services/plugins.cjs');

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test('resolveImageData decodes t-note-asset attachments and base64 data URIs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-imgio-'));
  const lib = openLibrary(dir);
  try {
    const att = lib.command('attachment.add', {
      name: 'pixel.png',
      mime: 'image/png',
      data: PNG_1X1,
    });
    const fromAsset = await resolveImageData(att.url, lib);
    assert.equal(fromAsset.mime, 'image/png');
    assert.equal(fromAsset.name, 'pixel.png');
    assert.equal(Buffer.compare(fromAsset.buffer, PNG_1X1), 0);

    const fromData = await resolveImageData('data:image/png;base64,' + PNG_1X1.toString('base64'), lib);
    assert.equal(fromData.mime, 'image/png');
    assert.equal(Buffer.compare(fromData.buffer, PNG_1X1), 0);

    await assert.rejects(() => resolveImageData('file:///etc/passwd', lib), /Unsupported image URL/);
    await assert.rejects(() => resolveImageData('http://127.0.0.1:8080/a.png', lib), /private network/);
    await assert.rejects(() => resolveImageData('http://169.254.169.254/latest', lib), /private network/);
    await assert.rejects(
      () =>
        resolveImageData('https://example.com/huge.png', lib, async () => ({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-length': String(30 * 1024 * 1024), 'content-type': 'image/png' }),
          body: { cancel: async () => {} },
        })),
      /25 MB/,
    );
  } finally {
    lib.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HTML bulk import extracts title, keywords tags, timestamps, and inline images', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-htmlimp-'));
  const htmlDir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-htmlsrc-'));
  const lib = openLibrary(dir);
  try {
    const sampleHtml = `<!doctype html>
<html>
<head>
  <title>Architecture &amp; Design</title>
  <meta name="keywords" content="backend, design, architecture">
  <meta name="created" content="2026-01-15T10:30:00Z">
</head>
<body>
  <h2>Overview</h2>
  <p>Hello <strong>world</strong>.</p>
  <img src="data:image/png;base64,${PNG_1X1.toString('base64')}" alt="dot">
</body>
</html>`;
    const meta = extractHtmlMetadata(sampleHtml);
    assert.equal(meta.title, 'Architecture & Design');
    assert.deepEqual(meta.tags, ['backend', 'design', 'architecture']);
    assert.equal(meta.createdAt, Date.parse('2026-01-15T10:30:00Z'));

    const htmlPath = path.join(htmlDir, 'raw-export-123.html');
    fs.writeFileSync(htmlPath, sampleHtml, 'utf8');
    const summary = importNotes(lib, [htmlPath]);
    assert.equal(summary.count, 1);

    const db = lib.load();
    const note = db.notes.find((n) => n.id === summary.ids[0]);
    assert.equal(note.title, 'Architecture & Design');
    assert.equal(note.createdAt, Date.parse('2026-01-15T10:30:00Z'));
    assert.equal(note.tagIds.length, 3);
    assert.match(note.body, /t-note-asset:\/\/file\//);
    assert.match(note.body, /\*\*world\*\*/);
  } finally {
    lib.close();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(htmlDir, { recursive: true, force: true });
  }
});

test('local HTTP/MCP server records sanitized request logs and supports clearing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-httplog-'));
  const lib = openLibrary(dir);
  const token = 'secret-test-token-12345';
  const srv = await startServer({
    library: lib,
    port: 0,
    token,
    writable: () => false,
    onChange: () => {},
  });
  try {
    const base = 'http://127.0.0.1:' + srv.port;
    const unauth = await fetch(base + '/notes');
    assert.equal(unauth.status, 401);
    const ok = await fetch(base + '/notebooks', {
      headers: { authorization: 'Bearer ' + token },
    });
    assert.equal(ok.status, 200);

    const logs = srv.logs();
    assert.equal(logs.length, 2);
    assert.equal(logs[0].status, 200);
    assert.equal(logs[0].path, '/notebooks');
    assert.equal(logs[1].status, 401);
    assert.ok(!JSON.stringify(logs).includes(token), 'Bearer token must never be logged');

    srv.clearLogs();
    assert.equal(srv.logs().length, 0);
  } finally {
    await srv.close();
    lib.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sync checkpoint reset and endpoint network diagnosis work cleanly', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-syncdiag-'));
  try {
    const fakeUrl = 'https://sync.example.com/notes';
    const fakeSyncDir = path.join(dir, 'sync');
    fs.mkdirSync(fakeSyncDir, { recursive: true });
    // Calling resetSyncCheckpoint on non-existent checkpoint returns false cleanly
    assert.equal(resetSyncCheckpoint(dir, fakeUrl), false);

    const checks = await diagnoseEndpoints({
      settings: { couchURL: fakeUrl, aiEnabled: true, aiURL: 'https://api.example.com/v1' },
      secrets: {},
      fetcher: async (u) => ({ status: u.includes('sync') ? 200 : 503 }),
    });
    assert.equal(checks.length, 2);
    assert.equal(checks[0].ok, true);
    assert.equal(checks[0].status, 200);
    assert.equal(checks[1].ok, false);
    assert.equal(checks[1].status, 503);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('JS plugin manifest loads entry script safely and blocks path traversal', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-jsplug-'));
  try {
    fs.writeFileSync(
      path.join(dir, 'index.js'),
      'tnote.registerSlashCommand({ label: "Demo", insert: "DEMO" });\n' +
        'tnote.registerMarkdownTransform((html) => html.replace("FOO", "BAR"));\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(dir, 't-note-plugin.json'),
      JSON.stringify({
        id: 'demo-ext',
        name: 'Demo Extension',
        entry: 'index.js',
      }),
      'utf8',
    );
    const loaded = loadPlugin(dir, []);
    assert.equal(loaded.entry, 'index.js');
    assert.match(loaded.script, /registerSlashCommand/);

    // Verify plugin runtime execution & clean teardown
    const runtime = await import('../../src/renderer/lib/plugin-runtime.js');
    runtime.syncPluginRuntime([loaded], {});
    assert.equal(runtime.getPluginSlashCommands().length, 1);
    assert.equal(runtime.getPluginSlashCommands()[0].label, 'Demo');
    assert.equal(runtime.applyPluginMarkdownTransforms('<p>FOO</p>'), '<p>BAR</p>');

    // Disabling plugin disposes its registrations cleanly
    runtime.syncPluginRuntime([{ ...loaded, enabled: false }], {});
    assert.equal(runtime.getPluginSlashCommands().length, 0);
    assert.equal(runtime.applyPluginMarkdownTransforms('<p>FOO</p>'), '<p>FOO</p>');

    // Path traversal must be rejected
    fs.writeFileSync(
      path.join(dir, 't-note-plugin.json'),
      JSON.stringify({ id: 'bad-ext', name: 'Bad', entry: '../escape.js' }),
      'utf8',
    );
    assert.throws(() => loadPlugin(dir, []), /Invalid plugin entry file path/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
