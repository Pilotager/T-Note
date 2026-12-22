export function buildContextItems({ menu, db, sort, setSort, runAction }) {
  if (!menu) return [];
  const item = (label, name, payload = {}) => [label, () => runAction(name, payload)];
  if (menu.type === 'sort') {
    return [
      ['Date Updated', 'updatedAt'],
      ['Date Created', 'createdAt'],
      ['Title', 'title'],
      ['Relevance', 'relevance'],
    ]
      .map(([label, field]) => [
        (sort.field === field ? '✓  ' : '') + label,
        () => setSort({ field, desc: field !== 'title' }),
      ])
      .concat([['Reverse Order', () => setSort({ ...sort, desc: !sort.desc })]]);
  }
  if (menu.type === 'book') {
    return [
      item('Open as Workspace', 'workspace', menu),
      item('Git project…', 'project', {bookId:menu.id}),
      item('New Sub Notebook…', 'newBook', { parentId: menu.id }),
      item('Edit Notebook…', 'renameBook', menu),
      item('Set as Default', 'defaultBook', menu),
      item('Move Up', 'reorderBook', { ...menu, direction: -1 }),
      item('Move Down', 'reorderBook', { ...menu, direction: 1 }),
      item('Import into Notebook…', 'importFolder', { bookId: menu.id }),
      item('Export Notebook…', 'exportBook', { bookId: menu.id }),
      ...(menu.id === 'inbox' ? [] : [item('Delete Notebook…', 'deleteBook', menu)]),
    ];
  }
  if (menu.type === 'tag') {
    return [item('Edit Tag…', 'renameTag', menu), item('Delete Tag…', 'deleteTag', menu)];
  }
  const n = db.notes.find((entry) => entry.id === menu.id);
  if (n?.trashed) {
    return [item('Restore', 'restore', menu), item('Delete Permanently…', 'erase', menu)];
  }
  return [
    [n?.pinned ? 'Unpin' : 'Pin to Top', 'pin'],
    ['Open in New Tab', 'openInTab'],
    ['Open in New Window', 'newWindow'],
    ['Move to Notebook…', 'move'],
    ['Add Tag…', 'setTags'],
    ['Set Status…', 'setStatus'],
    ['Duplicate', 'duplicate'],
    ['Copy Note Link', 'copyLink'],
    ['Copy Note Reference for AI', 'copyAIReference'],
    ['Prepare AI References', 'referencePack'],
    ['Revision History…', 'history'],
    ['Export…', 'export'],
    ['Move to Trash', 'trash'],
  ].map(([label, action]) => item(label, action, menu));
}
