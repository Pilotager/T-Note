function detachTemplate(lib, { id, bookId, trash = false }) {
  return lib.transaction(() => {
    const { prefs } = lib.load();
    const list = prefs.templates || [],
      template = list.find((t) => t.id === id);
    if (!template) throw Error('Select a custom template.');
    const note = lib.command('note.create', {
      title: template.name,
      body: template.body,
      bookId: bookId || prefs.defaultBookId || 'inbox',
    });
    if (trash) {
      lib.command('note.trash', { id: note.id });
      lib.command('prefs.set', {
        key: 'trashedTemplates',
        value: { ...prefs.trashedTemplates, [note.id]: template },
      });
    }
    lib.command('prefs.set', { key: 'templates', value: list.filter((t) => t.id !== id) });
    return note;
  });
}
function finalizeTrash(lib, name, p) {
  const saved = lib.load().prefs.trashedTemplates || {};
  const ids = p.ids || [p.id];
  if (!ids.some((id) => saved[id])) return lib.command(name, p);
  return lib.transaction(() => {
    const templates = [...(lib.load().prefs.templates || [])],
      metadata = { ...saved },
      ordinary = [];
    for (const id of ids) {
      if (name === 'note.restore' && saved[id] && !p.bookId) {
        if (!templates.some((t) => t.id === saved[id].id)) templates.push(saved[id]);
        lib.command('note.delete', { id });
      } else ordinary.push(id);
      delete metadata[id];
    }
    const result = ordinary.length ? lib.command(name, { ...p, ids: ordinary }) : [];
    lib.command('prefs.set', { key: 'templates', value: templates });
    lib.command('prefs.set', { key: 'trashedTemplates', value: metadata });
    return result;
  });
}
module.exports = { detachTemplate, finalizeTrash };
