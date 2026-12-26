'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  crypto = require('node:crypto');
const { mkdtempSync, rmSync, readFileSync, mkdirSync, writeFileSync, statSync } = require('node:fs');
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
      return send(200, { docs: [...docs.keys()].filter((id) => pattern.test(id)).map((_id) => ({ _id })) });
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
    type: 'samplenote-v2',
    _rev: 'original',
    salt: salt.toString('base64'),
    index: Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64'),
  });
  const body = '[next](t-note://note/other)';
  for (const writer of [true, false]) {
    const directory = temp(t);
    const library = openLibrary(directory);
    t.after(() => library.close());
    if (writer) library.command('note.create', { title: 'Shared', body });
    await syncLibrary({
      library,
      directory,
      settings: { couchURL: remote.url },
      secrets: { syncKey: 'secret' },
    });
    assert.equal(library.load().notes[0].body, body);
  }
  assert.ok([...remote.docs.keys()].some((id) => id.startsWith('samplenote-blob-')));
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
test('MCP extended tools, SQLite FTS5 search, resources, and Streamable HTTP SSE compatibility', async (t) => {
  const { library, services } = service(t),
    port = await ephemeralPort();
  const workBook = library.command('book.create', { name: 'Engineering' });
  const apiTag = library.command('tag.create', { name: 'backend', color: '#4c88ff' });
  const n1 = library.command('note.create', {
    title: 'Alpha Architecture',
    body: 'Initial overview.\nSection: token token\nEnd.',
    bookId: workBook.id,
    tagIds: [apiTag.id],
    status: 'active',
    pinned: true,
  });
  const n2 = library.command('note.create', {
    title: 'Beta Linker',
    body: `References [Alpha](t-note://note/${n1.id}) and mentions quantum indexing.`,
    status: 'onHold',
  });
  library.command('note.update', { id: n1.id, body: n1.body + '\nRevision line.' });

  await services.call('settings:set', { mcpPort: port, mcpEnabled: true, mcpWritable: false });
  const { url, token } = await services.call('mcp:credentials');
  async function rpc(method, params, extra = {}) {
    return fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...extra },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
  }
  async function callTool(name, args = {}) {
    const res = await (await rpc('tools/call', { name, arguments: args })).json();
    return { isError: Boolean(res.result.isError), raw: res.result.content[0].text };
  }

  // Initialize advertises resources + tools, and supports SSE-only Accept negotiation
  const initJsonRes = await rpc(
    'initialize',
    { protocolVersion: '2025-11-25', clientInfo: { name: 'test-suite' } },
    { Accept: 'application/json, text/event-stream' },
  );
  assert.match(initJsonRes.headers.get('content-type') || '', /application\/json/);
  const initPayload = await initJsonRes.json();
  assert.equal(initPayload.result.protocolVersion, '2025-11-25');
  assert.ok(initPayload.result.capabilities.resources);
  assert.ok(initPayload.result.capabilities.tools);

  const sseRes = await rpc('ping', {}, { Accept: 'text/event-stream' });
  assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/);
  const sseBody = await sseRes.text();
  assert.match(sseBody, /^event: message\ndata: /);
  const sseJson = JSON.parse(sseBody.replace(/^event: message\ndata: /, '').trim());
  assert.deepEqual(sseJson.result, {});

  // Read-only mode hides write tools (patch_note, trash_note, create_note, ...)
  const roTools = (await (await rpc('tools/list', {})).json()).result.tools.map((x) => x.name);
  assert.ok(roTools.includes('list_notes'));
  assert.ok(roTools.includes('get_backlinks'));
  assert.ok(roTools.includes('list_revisions'));
  assert.ok(roTools.includes('list_decisions'));
  assert.ok(!roTools.includes('patch_note'));
  assert.ok(!roTools.includes('trash_note'));
  assert.equal((await callTool('patch_note', { id: n1.id, append: 'x' })).isError, true);
  assert.equal((await callTool('trash_note', { id: n2.id })).isError, true);

  // list_notes filtering, sorting, and pagination
  const listed = JSON.parse(
    (
      await callTool('list_notes', {
        bookId: workBook.id,
        tagId: apiTag.id,
        status: 'active',
        pinned: true,
        sort: 'title',
        desc: false,
        limit: 10,
        offset: 0,
      })
    ).raw,
  );
  assert.equal(listed.total, 1);
  assert.equal(listed.notes.length, 1);
  assert.equal(listed.notes[0].id, n1.id);
  assert.ok(!Object.hasOwn(listed.notes[0], 'body'));
  assert.ok(listed.notes[0].excerpt.includes('Initial overview.'));

  const page2 = JSON.parse((await callTool('list_notes', { limit: 1, offset: 1 })).raw);
  assert.equal(page2.total, 2);
  assert.equal(page2.notes.length, 1);

  // search_notes via SQLite FTS5 with filters and empty-query fallback
  const ftsHits = JSON.parse((await callTool('search_notes', { query: 'quantum', status: 'onHold' })).raw);
  assert.equal(ftsHits.length, 1);
  assert.equal(ftsHits[0].id, n2.id);
  assert.ok(typeof ftsHits[0].snippet === 'string' && ftsHits[0].snippet.includes('quantum'));

  const lineHit = JSON.parse((await callTool('search_notes', { query: 'token' })).raw)[0];
  assert.deepEqual(lineHit.matches[0], {
    line: 2,
    uri: 't-note://note/' + n1.id + '#L2',
    text: 'Section: token token',
    before: 'Initial overview.',
    after: 'End.',
  });
  const ftsFilteredOut = JSON.parse(
    (await callTool('search_notes', { query: 'quantum', bookId: workBook.id })).raw,
  );
  assert.equal(ftsFilteredOut.length, 0);

  const restAll = await (
    await fetch(url.replace(/\/mcp$/, '/notes'), { headers: { Authorization: 'Bearer ' + token } })
  ).json();
  assert.equal(Array.isArray(restAll), true);
  assert.equal(restAll.length, 2);

  // get_backlinks & list_revisions
  const backlinks = JSON.parse((await callTool('get_backlinks', { id: n1.id })).raw);
  assert.equal(backlinks.length, 1);
  assert.equal(backlinks[0].id, n2.id);

  const revisions = JSON.parse((await callTool('list_revisions', { id: n1.id, limit: 5 })).raw);
  assert.equal(revisions.length, 1);
  assert.equal(revisions[0].noteId, n1.id);
  assert.equal(revisions[0].title, 'Alpha Architecture');

  // MCP resources: list, templates, read, and missing URI error
  const resList = (await (await rpc('resources/list', {})).json()).result.resources;
  assert.ok(resList.some((r) => r.uri === 't-note://notebooks'));
  assert.ok(resList.some((r) => r.uri === 't-note://tags'));
  assert.ok(resList.some((r) => r.uri === 't-note://note/' + n1.id));

  const resTemplates = (await (await rpc('resources/templates/list', {})).json()).result.resourceTemplates;
  assert.equal(resTemplates[0].uriTemplate, 't-note://note/{id}');

  const noteRes = (await (await rpc('resources/read', { uri: 't-note://note/' + n1.id })).json()).result;
  assert.equal(noteRes.contents[0].mimeType, 'text/markdown');
  assert.match(noteRes.contents[0].text, /^# Alpha Architecture\n\n/);
  const noteUri = 't-note://note/' + n1.id;
  for (const [fragment, expected] of [
    ['#L2', 'Section: token token'],
    ['#L2-L3', 'Section: token token\nEnd.'],
  ]) {
    const uri = noteUri + fragment;
    const response = await (await rpc('resources/read', { uri })).json();
    assert.deepEqual(response.result.contents, [{ uri, mimeType: 'text/markdown', text: expected }]);
  }
  for (const fragment of ['#L0', '#L3-L2', '#L2-L50', '#other']) {
    const response = await (await rpc('resources/read', { uri: noteUri + fragment })).json();
    assert.equal(response.error.code, -32002);
  }

  const booksRes = (await (await rpc('resources/read', { uri: 't-note://notebooks' })).json()).result;
  assert.ok(JSON.parse(booksRes.contents[0].text).some((b) => b.id === workBook.id));

  const tagsRes = (await (await rpc('resources/read', { uri: 't-note://tags' })).json()).result;
  assert.ok(JSON.parse(tagsRes.contents[0].text).some((tg) => tg.id === apiTag.id));

  const missingRes = await (await rpc('resources/read', { uri: 't-note://note/nonexistent' })).json();
  assert.equal(missingRes.error.code, -32002);

  const plan = library.command('note.create', {
    body: '# Plan\r\n```decision\r\nCache?\r\n- [ ] Local\r\n- [x] Shared\r\nReason: Fresh data\r\n```',
  });
  const choices = JSON.parse((await callTool('list_decisions', { id: plan.id })).raw);
  assert.equal(choices.version, plan.version);
  assert.deepEqual(choices.decisions, [
    {
      line: 2,
      end: 7,
      question: 'Cache?',
      options: ['Local', 'Shared'],
      selected: 'Shared',
      reason: 'Fresh data',
    },
  ]);
  library.command('note.trash', { id: plan.id });
  assert.equal((await callTool('list_decisions', { id: plan.id })).isError, true);

  // Enable write mode and test patch_note + trash_note
  await services.call('settings:set', { mcpWritable: true });
  const rwTools = (await (await rpc('tools/list', {})).json()).result.tools.map((x) => x.name);
  assert.ok(rwTools.includes('patch_note'));
  assert.ok(rwTools.includes('trash_note'));

  const day = library.command('daily.open', { date: '2026-12-11' });
  library.command('note.update', { id: day.id, body: '- [ ] Test' });
  const [todo] = JSON.parse((await callTool('list_tasks')).raw);
  assert.ok(
    !(await callTool('toggle_task', { id: todo.id, line: todo.line, expectedVersion: todo.version })).isError,
  );
  assert.match(JSON.parse((await callTool('get_daily_note', { date: '2026-12-11' })).raw).body, /\[x\]/);
  const sectionNote = library.command('note.create', { body: '# A\nold\n## A1\nkeep?\n# B\nsafe' });
  const sectionArgs = { id: sectionNote.id, heading: 'A' };
  const part = JSON.parse((await callTool('get_section', sectionArgs)).raw);
  assert.equal(part.content, 'old\n## A1\nkeep?');
  const request = { ...sectionArgs, expectedVersion: part.version, content: 'new' };
  assert.ok(!(await callTool('update_section', request)).isError);
  assert.ok((await callTool('update_section', request)).isError);
  assert.equal(library.command('note.get', { id: sectionNote.id }).body, '# A\nnew\n# B\nsafe');
  const revision = library.command('revision.list', { id: sectionNote.id })[0];
  assert.ok(
    JSON.parse((await callTool('get_note_diff', { id: sectionNote.id, revisionId: revision.id })).raw).changes
      .length,
  );
  assert.ok(JSON.parse((await callTool('get_related_notes', { id: n1.id })).raw).some((n) => n.id === n2.id));
  assert.ok(JSON.parse((await callTool('search_by_date', { from: 0 })).raw).length);
  assert.ok(
    !(await callTool('batch_update_notes', { ids: [sectionNote.id, day.id], status: 'completed' })).isError,
  );
  assert.equal(library.command('note.get', { id: day.id }).status, 'completed');
  const review = library.command('agent.list').find((r) => r.noteId === sectionNote.id);
  assert.equal(review.action, 'batch_update_notes');
  library.command('agent.resolve', { id: review.id, reject: true });
  assert.equal(library.command('note.get', { id: sectionNote.id }).status, 'none');
  const older = library.command('agent.list').find((r) => r.noteId === sectionNote.id);
  assert.throws(() => library.command('agent.resolve', { id: older.id, reject: true }), /changed/);
  // Ambiguous replace fails without replaceAll
  const ambiguous = await callTool('patch_note', { id: n1.id, find: 'token', replace: 'item' });
  assert.equal(ambiguous.isError, true);
  assert.match(ambiguous.raw, /multiple locations/);

  // replaceAll succeeds
  const replacedAll = await callTool('patch_note', {
    id: n1.id,
    find: 'token',
    replace: 'item',
    replaceAll: true,
  });
  assert.equal(replacedAll.isError, false);
  const patchedNote = JSON.parse(replacedAll.raw);
  assert.match(patchedNote.body, /Section: item item/);

  // Stale expectedUpdatedAt rejected
  const stale = await callTool('patch_note', {
    id: n1.id,
    append: '\nStale',
    expectedUpdatedAt: n1.updatedAt,
  });
  assert.equal(stale.isError, true);

  // Prepend + append with matching expectedUpdatedAt succeeds
  const wrapped = await callTool('patch_note', {
    id: n1.id,
    prepend: 'TOP\n',
    append: '\nBOTTOM',
    expectedUpdatedAt: patchedNote.updatedAt,
  });
  assert.equal(wrapped.isError, false);
  const wrappedNote = JSON.parse(wrapped.raw);
  assert.ok(wrappedNote.body.startsWith('TOP\n'));
  assert.ok(wrappedNote.body.endsWith('\nBOTTOM'));

  const sample = library.command('note.create', { body: 'one two' });
  const patch = (edits) => callTool('patch_note', { id: sample.id, edits, expectedVersion: sample.version });
  const first = { find: 'one', replace: 'three' };
  for (const invalid of [[], [first, { find: 'missing', replace: '' }], [null], [{ find: 'two' }]]) {
    assert.equal((await patch(invalid)).isError, true);
    assert.equal(library.command('note.get', { id: sample.id }).body, 'one two');
  }
  const saved = await patch([first, { find: 'three two', replace: 'done' }]);
  assert.ok(!saved.isError);
  assert.equal(library.command('note.get', { id: sample.id }).body, 'done');
  assert.equal(library.command('note.get', { id: sample.id }).version, sample.version + 1);

  // trash_note moves note to Trash (recoverable, not deleted) and hides it from read_note / resources/read
  const trashed = await callTool('trash_note', { id: n2.id });
  assert.equal(trashed.isError, false);
  assert.equal(JSON.parse(trashed.raw).trashed, true);
  assert.equal((await callTool('read_note', { id: n2.id })).isError, true);
  assert.equal(
    (await (await rpc('resources/read', { uri: 't-note://note/' + n2.id })).json()).error.code,
    -32002,
  );
  assert.equal(library.command('note.get', { id: n2.id }).trashed, true);
});
test('persistent local backup, plugin setup, configurable AI and retired publishing', async (t) => {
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
  await assert.rejects(services.call('share:publish', { id: note.id }), /Unknown desktop service/);
  await assert.rejects(
    services.call('settings:set', { davURL: 'https://example.org' }),
    /Unknown preference/,
  );
  assert.equal(requests.length, 1);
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
test('MCP token persists in a 0600 local file without touching macOS safeStorage', async (t) => {
  const userDir = temp(t);
  const library = openLibrary(userDir);
  t.after(() => library.close());
  // Seed a legacy sealed mcpToken to confirm upgrade never calls safeStorage
  writeFileSync(
    path.join(userDir, 'desktop-services.json'),
    JSON.stringify({ config: { mcpEnabled: false }, sealed: { mcpToken: 'legacy-keychain-blob' } }),
  );
  const throwingSafeStorage = {
    isEncryptionAvailable: () => {
      throw Error('safeStorage must not be called for MCP token');
    },
    encryptString: () => {
      throw Error('safeStorage must not be called for MCP token');
    },
    decryptString: () => {
      throw Error('safeStorage must not be called for MCP token');
    },
  };
  const port = await ephemeralPort();
  const s1 = createServices({ userDir, library, safeStorage: throwingSafeStorage });
  t.after(() => s1.close());
  await s1.call('settings:set', { mcpPort: port, mcpEnabled: true });
  const c1 = await s1.call('mcp:credentials');
  assert.ok(c1.token.length >= 32);
  const tokenPath = path.join(userDir, 'mcp-token');
  assert.equal(readFileSync(tokenPath, 'utf8').trim(), c1.token);
  assert.equal(statSync(tokenPath).mode & 0o777, 0o600);
  const persisted = JSON.parse(readFileSync(path.join(userDir, 'desktop-services.json'), 'utf8'));
  assert.equal(Object.hasOwn(persisted.sealed || {}, 'mcpToken'), false);

  await s1.call('mcp:rotate');
  const c2 = await s1.call('mcp:credentials');
  assert.notEqual(c2.token, c1.token);
  await s1.close();

  // Reopen services and confirm the rotated token reloads cleanly without safeStorage
  const s2 = createServices({ userDir, library, safeStorage: throwingSafeStorage });
  t.after(() => s2.close());
  s2.start();
  await s2.call('settings:set', { mcpEnabled: true });
  const c3 = await s2.call('mcp:credentials');
  assert.equal(c3.token, c2.token);
  const probe = await s2.call('mcp:test');
  assert.equal(probe.ok, true);
  assert.equal(probe.toolCount, 16);
  assert.ok(probe.tools.includes('list_decisions'));
  assert.ok(probe.tools.includes('list_notes'));
  assert.ok(probe.resourceCount >= 2);
  // Self-test must clean up its temporary MCP session
  const afterProbe = await s2.call('settings:get');
  assert.equal(
    (afterProbe.sessions || []).some((s) => s.client === 't-note-self-test'),
    false,
  );
});

test('incremental backups verify all referenced blocks and restore journal history', async (t) => {
  const { library, services } = service(t),
    dir = temp(t);
  const n = library.command('note.create', { title: 'a', body: 'first' });
  library.command('note.update', { id: n.id, body: 'next' });
  await services.call('settings:set', { backupDirectory: dir });
  await services.call('backup:run');
  const root = path.join(dir, 'T-Note-history');
  const file = path.join(
    root,
    require('node:fs')
      .readdirSync(root)
      .find((f) => f.endsWith('.json')),
  );
  const { readSnapshot } = require('../../src/main/services/snapshots.cjs');
  const result = readSnapshot(file);
  assert.equal(result.notes[0].body, 'next');
  assert.equal(result.revisions[0].snapshot.body, 'first');
  const id = JSON.parse(readFileSync(file)).notes[0];
  writeFileSync(path.join(root, 'objects', id), 'corrupt');
  assert.throws(() => readSnapshot(file), /checksum/);
});

test('backup checkpoints survive restart, cover settings and attachments, retry failures and preserve previous JSON', async (t) => {
  const dir = temp(t),
    userDir = temp(t);
  const library = openLibrary(userDir);
  let svc = createServices({ userDir, library });
  const note = library.command('note.create', { title: 'Original', body: 'Source' });
  for (let i = 0; i < 70; i++)
    library.command('note.create', { title: 'row ' + i, body: '这是第' + i + '行' });
  await svc.call('settings:set', { backupDirectory: dir });
  const first = await svc.call('backup:run');
  const inode = require('node:fs').statSync(first.path).ino;
  await svc.close();
  library.close();
  const db = openLibrary(userDir);
  t.after(() => db.close());
  svc = createServices({ library: db, userDir });
  t.after(() => svc.close());
  assert.equal((await svc.call('backup:run')).time, first.time);
  assert.equal(require('node:fs').statSync(first.path).ino, inode);
  db.command('prefs.set', { key: 'editorFontSize', value: 17 });
  await svc.call('backup:run');
  assert.equal(JSON.parse(readFileSync(first.path)).prefs.editorFontSize, 17);
  db.command('attachment.add', { name: 'proof.png', data: Buffer.from('example') });
  const tag = db.command('tag.create', { name: 'test' });
  db.command('note.update', { id: note.id, tagIds: [tag.id], body: 'Edited' });
  db.command('agent.record', { id: note.id, before: note, action: 'patch_note', client: 'test' });
  const objects = path.join(dir, 'T-Note-history', 'objects');
  rmSync(objects, { recursive: true });
  writeFileSync(objects, 'broken directory');
  await assert.rejects(svc.call('backup:run'));
  assert.equal(JSON.parse(readFileSync(first.path)).attachments.length, 0);
  rmSync(objects);
  await svc.call('backup:run');
  const snapshot = JSON.parse(readFileSync(first.path));
  assert.equal(snapshot.notes.length, 71);
  assert.equal(snapshot.attachments[0].data, Buffer.from('example').toString('base64'));
  assert.equal(snapshot.agentReviews.length, 1);
  assert.deepEqual(snapshot.notes.find((n) => n.id === note.id).tagIds, [tag.id]);
  const copy = openLibrary(temp(t));
  try {
    copy.restore(snapshot);
    assert.deepEqual(copy.dump(), db.dump());
  } finally {
    copy.close();
  }
  writeFileSync(first.path, 'truncated');
  await svc.call('backup:run');
  assert.deepEqual(JSON.parse(readFileSync(first.path)), snapshot);
});

test('MCP activity keeps sessions separate, tracks only committed reviews and preserves locations', async (t) => {
  const { library, services } = service(t);
  const note = library.command('note.create', {
    body: '# Intro\nNotes\n\n# Work\n- [ ] Ship\n\n```decision\nWhich?\n- [ ] A\n- [ ] B\n```',
  });
  await services.call('settings:set', {
    mcpPort: await ephemeralPort(),
    mcpEnabled: true,
    mcpWritable: true,
  });
  const { url, token } = await services.call('mcp:credentials');
  const rpc = async (method, params, session) => {
    const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
    if (session) headers['mcp-session-id'] = session;
    return fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
  };
  const connect = async () =>
    (
      await rpc('initialize', {
        clientInfo: { name: 'Codex' },
        _meta: { 't-note/workspace': '/private/projects/Alpha' },
      })
    ).headers.get('mcp-session-id');
  const a = await connect(),
    b = await connect();
  const tool = async (session, name, args) =>
    (await (await rpc('tools/call', { name, arguments: args }, session)).json()).result;
  await tool(a, 'get_section', { id: note.id, heading: 'Work' });
  await rpc('resources/read', { uri: 't-note://note/' + note.id + '#L2' }, b);
  const check = { id: note.id, line: 5, expectedVersion: note.version, checked: true };
  assert.ok(!(await tool(a, 'toggle_task', check)).isError);
  assert.ok((await tool(a, 'toggle_task', check)).isError);
  const state = await services.call('settings:get');
  assert.equal(state.mcpSessions.length, 2);
  assert.equal(state.activity.length, 3);
  assert.equal(state.activity[0].workspace, 'Alpha');
  assert.ok(!JSON.stringify(state).includes('/private/projects'));
  assert.ok(!JSON.stringify(state).includes(a) && !JSON.stringify(state).includes(b));
  const [toggle, resource, section] = state.activity;
  assert.ok(state.mcpSessions.some((s) => s.sessionKey === section.sessionKey));
  assert.notEqual(resource.sessionKey, section.sessionKey);
  assert.equal(toggle.sessionKey, section.sessionKey);
  assert.deepEqual([toggle.line, resource.line, section.line], [5, 2, 4]);
  const overview = () => library.command('agent.overview', { ids: [note.id], reviews: [toggle.reviewId] });
  assert.deepEqual(overview().pending, [toggle.reviewId]);
  assert.equal(overview().notes[0].undecided, 1);
  assert.equal(overview().notes[0].checkedTaskCount, 1);
  assert.ok(!Object.hasOwn(overview().notes[0], 'body'));
  library.command('agent.resolve', { id: toggle.reviewId });
  assert.equal(overview().count, 0);
  library.command('note.update', { id: note.id, body: 'New line\n' + note.body.replace('[ ] A', '[x] A') });
  assert.equal(overview().notes[0].undecided, 0);
  assert.equal(library.command('reference.resolve', { id: note.id, anchor: section.anchor }).anchor, 'L5-L5');
});
