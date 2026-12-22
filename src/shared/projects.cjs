'use strict';

const editors = { vscode: 'VS Code', 'vscode-insiders': 'VS Code Insiders', cursor: 'Cursor' };

// Resolve the nearest binding, including a more specific binding on a child book.
function resolveProjects(books, links) {
  const parents = new Map(books.map((b) => [b.id, b.parentId]));
  const direct = new Map(links.map((link) => [link.bookId, link]));
  const resolved = new Map();
  for (const { id } of books) {
    const path = new Set();
    let key = id;
    while (key && !path.has(key) && !direct.has(key) && !resolved.has(key)) {
      path.add(key);
      key = parents.get(key);
    }
    const project = direct.get(key) || resolved.get(key);
    resolved.set(id, project);
    for (const child of path) resolved.set(child, project);
  }
  return resolved;
}

module.exports = { editors, resolveProjects };
