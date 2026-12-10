'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

test('range search combines notebook paths, quoted phrases, exclusions and tags', async () => {
  const { filterNotes } = await import('../../src/renderer/lib/catalog.js');
  const books = [
    { id: 'a', name: 'Project' },
    { id: 'b', name: 'Web', parentId: 'a' },
    { id: 'c', name: 'Client', parentId: 'b' },
  ];
  const tags = [{ id: 't', name: 'Open Issue' }];
  const notes = [
    { title: 'Case A', body: 'deadline missed', tagIds: ['t'], bookId: 'c', status: 'onHold' },
    { title: 'Case B', body: 'deadline missed', tagIds: ['t'], bookId: 'a', status: 'completed' },
  ];
  assert.deepEqual(
    filterNotes(notes, 'book:Web/Cli tag:"Open Issue" -status:completed body:"deadline missed"', books, tags),
    [notes[0]],
  );
  assert.deepEqual(filterNotes(notes, '-"deadline missed"', books, tags), []);
  assert.deepEqual(filterNotes(notes, 'title:"case b"', books, tags), [notes[1]]);
  assert.equal(filterNotes(notes, '', books, tags), notes);

  // Unloaded catalog notes with ftsHits Map + exclusion terms must not falsely reject on -exclude
  const catalogNotes = [
    { id: 'n1', title: 'Alpha', excerpt: 'intro text', tagIds: [], bookId: 'a', status: 'none' },
    { id: 'n2', title: 'Alpha Beta', excerpt: 'intro text', tagIds: [], bookId: 'a', status: 'none' },
  ];
  const ftsMap = new Map([['n1', { rank: -1.5, snippet: 'deep alpha match' }]]);
  assert.deepEqual(
    filterNotes(catalogNotes, 'alpha -beta', books, tags, ftsMap).map((n) => n.id),
    ['n1'],
  );
});
test('Kindle import remembers passages and merges additional passages with user edits', async () => {
  const { parseClippings, saveHighlights } = await import('../../integrations/clipper/kindle.js');
  const raw =
    'Book\n- Your Highlight on page 9\n\nFirst line.\n==========\nBook\n- Your Bookmark on page 2\n\n\n==========\n';
  const items = parseClippings(raw);
  const notes = {},
    state = {};
  let writes = 0;
  const storage = {
    async get(k) {
      return { [k]: state[k] };
    },
    async set(v) {
      Object.assign(state, v);
    },
  };
  async function req(_config, url, options = {}) {
    if (url === '/notes') {
      const note = { ...options.data, id: 'one', updatedAt: 1 };
      notes.one = note;
      writes++;
      return note;
    }
    if (url === '/notes/one') return notes.one;
    if (url === '/mcp') {
      const { body, expectedUpdatedAt } = options.data.params.arguments;
      assert.equal(expectedUpdatedAt, notes.one.updatedAt);
      notes.one.body = body;
      writes++;
      return { result: { content: [{ text: JSON.stringify(notes.one) }] } };
    }
  }
  assert.equal(await saveHighlights(items, 'b', { port: 19845 }, req, storage), 1);
  assert.equal(await saveHighlights(items, 'b', { port: 19845 }, req, storage), 0);
  notes.one.body += '\nmy comment';
  notes.one.updatedAt++;
  assert.equal(
    await saveHighlights(
      [...items, { title: 'Book', text: 'Another sentence.' }],
      'b',
      { port: 19845 },
      req,
      storage,
    ),
    1,
  );
  assert.equal(writes, 2);
  assert.match(notes.one.body, /my comment/);
  assert.match(notes.one.body, /Another sentence/);
});
