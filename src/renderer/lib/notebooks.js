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
