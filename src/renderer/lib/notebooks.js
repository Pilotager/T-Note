import { bookName } from './locale';

export function notebookPath(books, id) {
  const chain = [];
  const seen = new Set();
  while (id && !seen.has(id)) {
    seen.add(id);
    const book = books.find((b) => b.id === id);
    if (!book) break;
    chain.unshift(bookName(book));
    id = book.parentId;
  }
  return chain.join(' / ');
}

export function bookBranch(books, id) {
  const ids = new Set([id]);
  for (let i = 0; i < books.length; i++) {
    const size = ids.size;
    books.forEach((b) => {
      if (ids.has(b.parentId)) ids.add(b.id);
    });
    if (size === ids.size) break;
  }
  return ids;
}

export function flattenBookTree(books = []) {
  const byId = new Map(books.map((b) => [b.id, b]));
  const children = new Map();
  for (const b of books) {
    const parent = b.parentId && byId.has(b.parentId) && b.parentId !== b.id ? b.parentId : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(b);
  }
  const out = [];
  const visited = new Set();
  function walk(parentId, depth, ancestors) {
    for (const book of children.get(parentId) || []) {
      if (visited.has(book.id)) continue;
      visited.add(book.id);
      const name = bookName(book);
      const nextAncestors = [...ancestors, name];
      const kids = (children.get(book.id) || []).filter((k) => !visited.has(k.id));
      out.push({
        book,
        depth,
        hasChildren: kids.length > 0,
        parentId,
        name,
        path: nextAncestors.join(' / '),
      });
      if (kids.length) walk(book.id, depth + 1, nextAncestors);
    }
  }
  walk(null, 0, []);
  for (const book of books) {
    if (!visited.has(book.id)) {
      const name = bookName(book);
      out.push({ book, depth: 0, hasChildren: false, parentId: null, name, path: name });
    }
  }
  return out;
}
