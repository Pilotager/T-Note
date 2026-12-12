// The caller selects the shelf (All Notes, a notebook, status, or Trash).
// Searching within that shelf must not silently widen its scope or reorder it.
const normalize = (value) =>
  String(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase();
const qualifiers = new Set(['book', 'tag', 'status', 'title', 'body', 'is', 'has']);

export function queryTerms(query) {
  const terms = [];
  let token = '',
    quoted = false;
  const finish = () => {
    const exclude = token.startsWith('-') && token.length > 1;
    const text = exclude ? token.slice(1) : token;
    const colon = text.indexOf(':');
    const prefix = normalize(text.slice(0, colon));
    const field = colon > 0 && qualifiers.has(prefix) ? prefix : null;
    const value = normalize(field ? text.slice(colon + 1) : text);
    if (value) terms.push({ field, value, exclude });
    token = '';
  };
  for (let i = 0; i < query.length; i++) {
    const c = query[i];
    if (c === '\\' && ['"', '\\'].includes(query[i + 1])) token += query[++i];
    else if (c === '"') quoted = !quoted;
    else if (!quoted && /\s/.test(c)) finish();
    else token += c;
  }
  finish();
  return terms;
}

function bookPath(id, byId) {
  const parts = [],
    visited = new Set();
  let book = byId.get(id);
  while (book && !visited.has(book.id)) {
    parts.unshift(normalize(book.name));
    visited.add(book.id);
    book = byId.get(book.parentId);
  }
  return parts;
}

function matchBook(query, parts, bookId) {
  if (normalize(bookId) === query) return true;
  const segments = query.split('/').filter(Boolean);
  if (!segments.length) return false;
  return parts.some((_, start) =>
    segments.every((seg, index) => {
      const part = parts[start + index];
      if (!part) return false;
      return index === segments.length - 1 ? part.startsWith(seg.replace(/\*$/, '')) : part === seg;
    }),
  );
}

export function filterNotes(notes, query = '', books = [], tags = [], ftsMatchIds = null) {
  const terms = Array.isArray(query) ? query : queryTerms(String(query ?? ''));
  if (!terms.length) return notes;
  if (!Array.isArray(query) && terms.every((term) => term.exclude)) return [];
  const booksById = new Map(books.map((book) => [book.id, book]));
  const paths = new Map(books.map((book) => [book.id, bookPath(book.id, booksById)]));
  const tagNames = new Map(tags.map((tag) => [tag.id, normalize(tag.name)]));
  return notes.filter((note) => {
    const title = normalize(note.title),
      body = normalize(note.body ?? note.excerpt);
    const hasFullBody = typeof note.body === 'string';
    const ftsHit =
      ftsMatchIds instanceof Map
        ? ftsMatchIds.has(note.id)
        : ftsMatchIds instanceof Set && ftsMatchIds.has(note.id);
    const labels = (note.tagIds || []).map((id) => tagNames.get(id) || normalize(id));
    return terms.every(({ field, value, exclude }) => {
      let matches;
      switch (field) {
        case 'is':
        case 'has':
          // Complex predicates are evaluated against the SQLite snapshot.
          matches = ftsHit;
          break;
        case 'book':
          matches = matchBook(value, paths.get(note.bookId) || [], note.bookId);
          break;
        case 'tag':
          matches = labels.includes(value) || (note.tagIds || []).some((id) => normalize(id) === value);
          break;
        case 'status':
          matches = normalize(note.status || 'none').replace(/[-_\s]/g, '') === value.replace(/[-_\s]/g, '');
          break;
        case 'title':
          matches = title.includes(value);
          break;
        case 'body':
          matches = body.includes(value) || (!exclude && !hasFullBody && ftsHit);
          break;
        default:
          matches =
            title.includes(value) ||
            body.includes(value) ||
            labels.includes(value) ||
            (!exclude && !hasFullBody && ftsHit);
      }
      return exclude ? !matches : matches;
    });
  });
}
