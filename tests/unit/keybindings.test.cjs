const { test } = require('node:test');
const assert = require('node:assert/strict');
const { catalog, normalize, keyEvent, keySymbol, accelerator } = require('../../src/shared/keybindings.cjs');
test('Darwin keymap inventory, profiles and selector guards', () => {
  const all = catalog({ vimMode: true, sublimeKeymap: true });
  const counts = {};
  for (const r of all) {
    counts[r.source] = (counts[r.source] || 0) + 1;
    assert.ok(r.scope, r.selector);
    assert.ok(r.sequence);
  }
  assert.deepEqual(counts, { mac: 297, native: 56, print: 1, vim: 19, sublime: 23 });
  const command = (rows, scope, sequence) =>
    rows.find((r) => !r.shadowed && r.scope === scope && r.sequence === normalize(sequence))?.command;
  const base = catalog();
  assert.equal(command(base, 'global', 'cmd-ctrl-d'), 'core:daily-note');
  assert.equal(command(base, 'global', 'cmd-alt-t'), 'core:reopen-tab');
  assert.equal(command(base, 'global', 'cmd-0'), 'window:reset-font-size');
  assert.equal(command(base, 'text', 'cmd-d'), 'editor:delete-line');
  assert.equal(command(base, 'list', 'cmd-d'), 'core:duplicate-note');
  assert.equal(command(base, 'table', 'cmd-enter'), 'table-editor:escape');
  assert.equal(command(base, 'text', 'cmd-enter'), 'editor:insert-blank-line');
  assert.equal(command(all, 'text', 'cmd-d'), 'editor:select-next-occurrence');
  assert.equal(command(all, 'text', 'cmd-k cmd-d'), 'editor:skip-and-select-next-occurrence');
  assert.equal(command(all, 'global', 'cmd-shift-p'), 'core:toggle-telescope');
  assert.equal(command(base, 'global', 'cmd-shift-p'), 'export-print:print');
  assert.equal(command(all, 'preview', 'g g'), 'vim:move-to-start-of-file');
  assert.equal(command(base, 'preview', 'g g'), undefined);
  const row = base.find((r) => r.command === 'core:new-note');
  assert.equal(
    command(catalog({ shortcutOverrides: { [row.id]: 'cmd-p' } }), 'global', 'cmd-p'),
    row.command,
  );
  assert.equal(
    command(catalog({ keybindings: { 'new-note': 'Mod+Alt+N' } }), 'global', 'cmd-alt-n'),
    row.command,
  );
  assert.equal(
    command(catalog({ userKeymap: { '.note-list-bar': { 'x y': 'core:copy-note-uri' } } }), 'list', 'x y'),
    'core:copy-note-uri',
  );
});
test('keyboard normalization preserves modifier order, punctuation, legacy shortcuts and IME', () => {
  assert.equal(normalize('cmd-Z'), 'shift-cmd-z');
  assert.equal(normalize('Mod+Z'), 'cmd-z');
  assert.equal(keySymbol('cmd-k cmd-b'), '⌘K ⌘B');
  assert.equal(accelerator('cmd--'), 'Command+-');
  assert.equal(normalize('cmd-+'), 'cmd-+');
  assert.equal(keyEvent({ key: 'π', code: 'KeyP', altKey: true, metaKey: true }), 'alt-cmd-p');
  assert.equal(keyEvent({ key: 'p', code: 'KeyP', isComposing: true }), '');
});
