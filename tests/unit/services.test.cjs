'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  crypto = require('node:crypto');
const { mkdtempSync, rmSync, readFileSync, mkdirSync, writeFileSync } = require('node:fs');
const os = require('node:os'),
  path = require('node:path'),
  http = require('node:http');
const { openLibrary } = require('../../src/main/storage/library.cjs');
const { createServices } = require('../../src/main/services/index.cjs');
const { syncLibrary, mergeRecords, dataOf } = require('../../src/main/services/sync.cjs');

function temp(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 't-note-check-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return dir;
}
async function couch(t) {
  const docs = new Map();
  let rev = 0;
  const server = http.createServer(async (req, res) => {
    const key = decodeURIComponent(req.url.split('/').pop());
    const prev = docs.get(key);
    const send = (status, obj) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    if (req.method === 'GET') return prev ? send(200, prev) : send(404, { error: 'not_found' });
    const chunks = [];
    for await (const x of req) chunks.push(x);
    const value = JSON.parse(Buffer.concat(chunks));
    if (req.method === 'POST' && key === '_find') {
      const pattern = new RegExp(value.selector._id.$regex);
      return send(200, { docs: [...docs.keys()].filter(id => pattern.test(id)).map(_id => ({ _id })) });
    }
    if (prev && prev._rev !== value._rev) return send(409, { error: 'conflict' });
    const version = String(++rev);
    docs.set(key, { ...value, _rev: version });
    send(201, { ok: true, rev: version });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(
    () =>
      new Promise((done) => {
        server.close(done);
        server.closeAllConnections();
      }),
  );
  return { url: 'http://127.0.0.1:' + server.address().port + '/notes', docs };
}
test('first sync, offline merge, encrypted attachments, conflicts, tombstones, wrong passphrase', async (t) => {
  const db = await couch(t);
  function device() {
    const dir = temp(t),
      lib = openLibrary(dir);
    t.after(() => lib.close());
    return {
      lib,
      go: (key = 'secret') =>
        syncLibrary({
          library: lib,
          settings: { couchURL: db.url },
          secrets: { syncKey: key },
          directory: dir,
        }),
    };
  }
  const a = device(),
    b = device();
  const att = a.lib.command('attachment.add', {
    name: 'x.png',
    mime: 'image/png',
    data: Buffer.from('example'),
  });
  const n = a.lib.command('note.create', {
    title: 'Private subject',
    body: ['one', 'two', att.url].join('\n'),
  });
  await a.go();
  await b.go();
  assert.equal(b.lib.load().notes[0].title, n.title);
  assert.equal(b.lib.attachment(att.id).data.toString(), 'example');
  assert.ok(!JSON.stringify([...db.docs]).includes('Private subject'));
  a.lib.command('note.update', { id: n.id, body: 'A\ntwo\n' + att.url });
  b.lib.command('note.update', { id: n.id, body: 'one\nB\n' + att.url });
  await a.go();
  await b.go();
  await a.go();
  assert.equal(a.lib.load().notes[0].body, 'A\nB\n' + att.url);
  a.lib.command('note.update', { id: n.id, title: 'First' });
  b.lib.command('note.update', { id: n.id, title: 'Second' });
  await a.go();
  await b.go();
  await a.go();
  assert.equal(a.lib.load().notes.length, 2);
  assert.equal(b.lib.load().notes.length, 2);
  const titles = a.lib.load().notes.map((n) => n.title);
  assert.ok(titles.includes('First'));
  assert.ok(titles.includes('Second (conflict copy)'));
  await assert.rejects(() => a.go('wrong'), /passphrase/);
  a.lib.command('note.trash', { id: n.id });
  a.lib.command('note.delete', { id: n.id });
  await a.go();
  await b.go();
  assert.equal(b.lib.load().notes.length, 1);
});
test('two devices reuse an existing encrypted index across a protocol rename', async (t) => {
  const remote = await couch(t);
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync('secret', salt, 32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const bytes = Buffer.concat([cipher.update(JSON.stringify(dataOf({}))), cipher.final()]);
  remote.docs.set('samplenote-sync-v1', {
    type: 'samplenote-v2', _rev: 'original', salt: salt.toString('base64'),
    index: Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64'),
  });
  const body = '[next](t-note://note/other)';
  for (const writer of [true, false]) {
    const directory = temp(t);
    const library = openLibrary(directory);
    t.after(() => library.close());
    if (writer) library.command('note.create', { title: 'Shared', body });
    await syncLibrary({ library, directory, settings: { couchURL: remote.url }, secrets: { syncKey: 'secret' } });
    assert.equal(library.load().notes[0].body, body);
  }
  assert.ok([...remote.docs.keys()].some(id => id.startsWith('samplenote-blob-')));
  assert.ok(!remote.docs.has('t-note-sync-v1'));
});

function service(t, options = {}) {
  const userDir = temp(t),
    library = openLibrary(userDir);
  t.after(() => library.close());
  const aes = crypto.randomBytes(32);
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => {
      const iv = crypto.randomBytes(16),
        c = crypto.createCipheriv('aes-256-ctr', aes, iv);
      return Buffer.concat([iv, c.update(s), c.final()]);
    },
    decryptString: (b) => {
      const c = crypto.createDecipheriv('aes-256-ctr', aes, b.subarray(0, 16));
      return Buffer.concat([c.update(b.subarray(16)), c.final()]).toString();
    },
  };
  const services = createServices({ userDir, library, safeStorage, ...options });
  t.after(() => services.close());
  return { userDir, library, services };
}
async function ephemeralPort() {
  const s = http.createServer();
  await new Promise((done) => s.listen(0, '127.0.0.1', done));
  const port = s.address().port;
  await new Promise((done) => s.close(done));
  return port;
}
test('MCP is loopback-only, authenticated, read-only by default and writes on opt-in', async (t) => {
  const { library, services, userDir } = service(t),
    port = await ephemeralPort();
  const n = library.command('note.create', { title: 'MCP test', body: 'search match' });
  await services.call('settings:set', { mcpPort: port, mcpEnabled: true });
  const { url, token } = await services.call('mcp:credentials');
  assert.ok(!readFileSync(path.join(userDir, 'desktop-services.json'), 'utf8').includes(token));
  async function rpc(method, params, extra = {}) {
    return fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...extra },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
  }
  assert.equal((await rpc('initialize', {}, { Origin: 'https://outside.invalid' })).status, 403);
  assert.equal((await rpc('initialize', {}, { Authorization: 'Bearer wrong' })).status, 401);
  assert.equal(
    (await (await rpc('initialize', { protocolVersion: '2025-06-18' })).json()).result.protocolVersion,
    '2025-06-18',
  );
  const list = await (await rpc('tools/list', {})).json();
  assert.ok(!list.result.tools.some((x) => x.name === 'create_note'));
  const read = await (await rpc('tools/call', { name: 'read_note', arguments: { id: n.id } })).json();
  assert.equal(JSON.parse(read.result.content[0].text).title, 'MCP test');
  await services.call('settings:set', { mcpWritable: true });
  const created = await (
    await rpc('tools/call', { name: 'create_note', arguments: { title: 'From an agent' } })
  ).json();
  assert.ok(!created.result.isError);
  assert.equal(library.load().notes.length, 2);
});
test('persistent local backup, plugin setup, configurable AI and publication', async (t) => {
  const dir = temp(t),
    plugin = temp(t);
  writeFileSync(
    path.join(plugin, 't-note-plugin.json'),
    JSON.stringify({
      id: 'test-theme',
      name: 'Test theme',
      css: 'body{font-size:15px}',
      commands: [{ id: 'daily', title: 'Daily', insert: '## Notes' }],
    }),
  );
  const requests = [];
  const { library, services } = service(t, {
    chooseDirectory: () => plugin,
    fetcher: async (url, init) => {
      requests.push([url, init]);
      return url.includes('/chat/completions')
        ? Response.json({ choices: [{ message: { content: 'Edited' } }] })
        : new Response(null, { status: 204 });
    },
  });
  const note = library.command('note.create', { title: '<Titles>', body: '**Body**' });
  await services.call('settings:set', {
    backupDirectory: dir,
    autoBackup: true,
    aiURL: 'http://localhost:9000/v1',
    aiModel: 'test',
    aiEnabled: true,
    davURL: 'https://example.org/dav',
    publicURL: 'https://public.example.org',
  });
  const backup = await services.call('backup:run');
  assert.equal(JSON.parse(readFileSync(backup.path)).notes[0].id, note.id);
  assert.equal((await services.call('plugins:install')).name, 'Test theme');
  assert.equal(
    (await services.call('plugins:toggle', { id: 'test-theme', enabled: false }))[0].enabled,
    false,
  );
  assert.equal(await services.call('ai:edit', { instruction: 'shorten', text: 'Text' }), 'Edited');
  assert.equal(requests[0][0], 'http://localhost:9000/v1/chat/completions');
  assert.equal(
    (await services.call('share:publish', { id: note.id })).url,
    'https://public.example.org/t-note-' + note.id + '.html',
  );
  assert.match(requests[1][1].body, /&lt;Titles&gt;/);
  assert.match(requests[1][1].body, /<strong>Body<\/strong>/);
  await services.call('share:unpublish', { id: note.id });
  assert.equal(requests[2][1].method, 'DELETE');
});
test('imports theme palette and CSS variables without running package scripts', async (t) => {
  const plugin = temp(t);
  mkdirSync(path.join(plugin, 'styles'));
  writeFileSync(
    path.join(plugin, 'package.json'),
    JSON.stringify({
      name: 'fixture-wave',
      theme: true,
      themeAppearance: 'dark',
      styleSheets: ['colors.css'],
      main: 'never-run.js',
    }),
  );
  writeFileSync(path.join(plugin, 'never-run.js'), "throw Error('Unexpected plugin execution')");
  writeFileSync(
    path.join(plugin, 'styles/colors.css'),
    '@layer theme.ui { :root { --test-ink: #334455; --sidebar-background: var(--test-ink); --primary-color: #8888ff; } }',
  );
  writeFileSync(
    path.join(plugin, 'palette.json'),
    JSON.stringify({ '--editor-background-color': '#26272b', '--text-color': '#ddd' }),
  );
  const { services } = service(t, { chooseDirectory: () => plugin });
  const installed = await services.call('plugins:install');
  assert.equal(installed.kind, 'theme');
  assert.match(installed.css, /--rail:#334455/);
  assert.match(installed.css, /--ed-bg:#26272b/);
  assert.match(installed.css, /--ink:#ddd/);
  assert.ok(installed.css.includes('.desktop.theme-' + installed.id));
  assert.equal((await services.call('plugins:list'))[0].kind, 'theme');
});
