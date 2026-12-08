const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { openLibrary } = require('../../src/main/storage/library.cjs'),
  { detachTemplate, finalizeTrash } = require('../../src/main/storage/template-actions.cjs');
test('template list move and trash commands never act on the previously selected note', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-template-keys-')),
    lib = openLibrary(dir);
  try {
    const keep = lib.command('note.create', { title: 'Keep', body: 'Unrelated note' }),
      template = { id: 'custom-template', name: 'Meeting', body: '## Agenda', category: 'My Templates' };
    lib.command('prefs.set', { key: 'templates', value: [template] });
    assert.throws(() => detachTemplate(lib, { id: 'official', trash: true }));
    const n = detachTemplate(lib, { id: template.id, trash: true });
    assert.ok(lib.load().notes.find((row) => row.id === n.id).trashed);
    finalizeTrash(lib, 'note.restore', { ids: [n.id] });
    assert.deepEqual(lib.load().prefs.templates, [template]);
    const moved = detachTemplate(lib, { id: template.id, bookId: 'inbox' });
    assert.equal(moved.body, template.body);
    assert.ok(!lib.load().notes.find((n) => n.id === keep.id).trashed);
  } finally {
    lib.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
