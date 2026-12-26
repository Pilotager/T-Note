'use strict';
const http = require('node:http');
const { timingSafeEqual, createHash, randomUUID } = require('node:crypto');
const str = { type: 'string' };
const bool = { type: 'boolean' };
const tags = { type: 'array', items: str };
const statusEnum = { enum: ['none', 'active', 'onHold', 'completed', 'dropped'] };
const baseFields = {
  title: str,
  body: str,
  bookId: str,
  tagIds: tags,
  status: statusEnum,
  pinned: bool,
};
function tool(name, description, properties, required = [], writes = false) {
  return {
    name,
    description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    writes,
  };
}
const linespec = { type: 'integer', minimum: 1, maximum: 100000000 };
const expected = { type: 'integer', minimum: 1 };
const selector = { id: str, heading: str, line: linespec };
const apiTools = [
  tool('get_related_notes', 'Find incoming and outgoing note links with direction.', { id: str }, ['id']),
  tool('get_note_diff', 'Compare a revision with the current note.', { id: str, revisionId: str }, [
    'id',
    'revisionId',
  ]),
  tool('search_by_date', 'Find notes between inclusive epoch-millisecond timestamps.', {
    from: { type: 'number' },
    to: { type: 'number' },
    field: { enum: ['updatedAt', 'createdAt'] },
    limit: { type: 'integer', minimum: 1, maximum: 500 },
  }),
  tool(
    'batch_update_notes',
    'Apply the same metadata to up to 100 active notes atomically.',
    { ids: tags, status: statusEnum, pinned: bool, bookId: str, addTagIds: tags, removeTagIds: tags },
    ['ids'],
    true,
  ),
  tool(
    'list_tasks',
    'List Markdown checkboxes across active notes. Optionally filter by book, checked or YYYY-MM-DD due date.',
    { bookId: str, checked: bool, due: str, limit: { type: 'integer', minimum: 1, maximum: 500 } },
  ),
  tool(
    'toggle_task',
    'Update one task using the line and version from list_tasks.',
    { id: str, line: linespec, expectedVersion: expected, hash: str, checked: bool },
    ['id', 'line', 'expectedVersion'],
    true,
  ),
  tool('get_daily_note', 'Read the existing daily note for a local date (YYYY-MM-DD). Defaults to today.', {
    date: str,
  }),
  tool(
    'list_decisions',
    'Read decisions in a note. Each top-level decision fence contains a question and at least two "- [ ] Option" lines. A null selection awaits the user. Read the choice and reason before proceeding.',
    { id: str },
    ['id'],
  ),
  tool('get_outline', 'Read note heading ranges and current version.', { id: str }, ['id']),
  tool('get_section', 'Read one section by heading or one-based heading line.', selector, ['id']),
  tool(
    'update_section',
    'Replace section contents including nested sections, keeping the heading. Supply the version from get_section.',
    { ...selector, content: str, expectedVersion: expected },
    ['id', 'content', 'expectedVersion'],
    true,
  ),
  tool('list_notes', 'List notes with filtering, sorting, and pagination without loading full bodies.', {
    bookId: str,
    tagId: str,
    status: statusEnum,
    pinned: bool,
    sort: { enum: ['updatedAt', 'createdAt', 'title'] },
    desc: bool,
    limit: { type: 'integer', minimum: 1, maximum: 100 },
    offset: { type: 'integer', minimum: 0, maximum: 100000 },
  }),
  tool(
    'search_notes',
    'Search titles and Markdown. Returns up to five matching body lines per note with context and anchored URIs.',
    {
      query: str,
      highlight: bool,
      bookId: str,
      tagId: str,
      status: statusEnum,
      limit: { type: 'integer', minimum: 1, maximum: 100 },
    },
  ),
  tool('read_note', 'Read a Markdown note by its stable ID.', { id: str }, ['id']),
  tool('get_backlinks', 'List active notes that link to the specified note ID.', { id: str }, ['id']),
  tool(
    'list_revisions',
    'List saved revision snapshots for a note (metadata and excerpt).',
    { id: str, limit: { type: 'integer', minimum: 1, maximum: 50 } },
    ['id'],
  ),
  tool('list_notebooks', 'List notebooks, including their parent IDs.', {}),
  tool('list_tags', 'List tags and their colors.', {}),
  tool('get_attachment', 'Read an attachment by its stable ID.', { id: str }, ['id']),
  tool('create_note', 'Create a Markdown note.', baseFields, [], true),
  tool(
    'update_note',
    'Update specified fields on a note.',
    {
      id: str,
      ...baseFields,
      expectedVersion: { type: 'integer', minimum: 1 },
      expectedUpdatedAt: { type: 'number' },
    },
    ['id'],
    true,
  ),
  tool(
    'patch_note',
    'Patch one note. Supply edits for 1–100 ordered replacements saved together, or use find, append or prepend.',
    {
      id: str,
      edits: {
        type: 'array',
        minItems: 1,
        maxItems: 100,
        items: {
          type: 'object',
          properties: { find: str, replace: str, replaceAll: bool },
          required: ['find', 'replace'],
          additionalProperties: false,
        },
      },
      find: str,
      replace: str,
      replaceAll: bool,
      append: str,
      prepend: str,
      expectedVersion: { type: 'integer', minimum: 1 },
      expectedUpdatedAt: { type: 'number' },
    },
    ['id'],
    true,
  ),
  tool('trash_note', 'Move a note to Trash (recoverable).', { id: str }, ['id'], true),
  tool(
    'create_notebook',
    'Create a notebook, optionally under a parent.',
    { name: str, parentId: str },
    ['name'],
    true,
  ),
  tool('create_tag', 'Create or find a tag.', { name: str, color: str }, ['name'], true),
];

function matchingLines(note, query) {
  const words = query.normalize('NFKC').toLowerCase().split(/\s+/);
  const matches = [];
  const lines = note.body.split(/\r?\n/);
  for (let i = 0; i < lines.length && matches.length < 5; i++) {
    const normalized = lines[i].normalize('NFKC').toLowerCase();
    const hit = words.map((word) => normalized.indexOf(word)).filter((pos) => pos >= 0);
    if (!hit.length) continue;
    const start = Math.max(0, Math.min(...hit) - 80);
    matches.push({
      line: i + 1,
      uri: 't-note://note/' + encodeURIComponent(note.id) + '#L' + (i + 1),
      text: lines[i].slice(start, start + 300),
      before: lines[i - 1]?.slice(-120) || '',
      after: lines[i + 1]?.slice(0, 120) || '',
    });
  }
  return matches;
}

// Keep only a display name. Never retain a client's absolute path.
function workspaceName(params, headers) {
  const hint =
    headers['x-t-note-workspace'] ||
    params?._meta?.['t-note/workspace'] ||
    params?.clientInfo?.workspace ||
    params?.roots?.[0]?.uri;
  if (typeof hint !== 'string') return '';
  try {
    const path = hint.startsWith('file:') ? new URL(hint).pathname : hint;
    return (
      decodeURIComponent(path)
        .split(/[\\/]/)
        .filter(Boolean)
        .pop()
        ?.replace(/[\x00-\x1f]/g, '')
        .slice(0, 64) || ''
    );
  } catch {
    return '';
  }
}

function summarizeNote(n, snippet) {
  const { body, ...meta } = n;
  const excerpt = String(body || '').slice(0, 200);
  return snippet !== undefined ? { ...meta, excerpt, snippet } : { ...meta, excerpt };
}

function readActiveNote(library, id) {
  try {
    const n = library.command('note.get', { id });
    if (!n || n.trashed) throw Error('Note not found.');
    return n;
  } catch {
    throw Error('Note not found.');
  }
}

function applyPatch(library, params) {
  const existing = readActiveNote(library, params.id);
  let nextBody = existing.body ?? '';
  if (
    params.edits &&
    ['find', 'replace', 'replaceAll', 'append', 'prepend'].some((k) => Object.hasOwn(params, k))
  )
    throw Error('Do not mix edits with legacy patch fields.');
  if (!params.edits && !['find', 'append', 'prepend'].some((k) => Object.hasOwn(params, k)))
    throw Error('Provide edits, find, append or prepend.');
  const edits = params.edits || (params.find !== undefined ? [params] : []);
  for (const { find, replace = '', replaceAll } of edits) {
    if (!find) throw Error('find must not be empty.');
    const first = nextBody.indexOf(find);
    if (first === -1) throw Error('Target text not found in note body.');
    if (!replaceAll && nextBody.indexOf(find, first + find.length) !== -1)
      throw Error(
        'Target text matched multiple locations; pass replaceAll: true or provide more surrounding context.',
      );
    nextBody = replaceAll
      ? nextBody.split(find).join(replace)
      : nextBody.slice(0, first) + replace + nextBody.slice(first + find.length);
  }
  if (params.prepend) nextBody = params.prepend + nextBody;
  if (params.append) nextBody += params.append;
  return library.command('note.update', {
    id: existing.id,
    body: nextBody,
    expectedVersion: params.expectedVersion,
    ...(params.expectedUpdatedAt !== undefined ? { expectedUpdatedAt: params.expectedUpdatedAt } : {}),
  });
}

function firstChange(previous, next) {
  let line = 1;
  for (let i = 0; i < next.length && previous[i] === next[i]; i++) if (next[i] === '\n') line++;
  return line;
}

// Only send locations to the UI. Keep large replacements and diff time bounded.
function changedLines(previous, next) {
  const parts =
    previous.length + next.length < 300000
      ? require('diff').diffLines(previous, next, { timeout: 12 })
      : null;
  if (!parts) return [firstChange(previous, next)];
  const lines = new Set();
  let line = 1;
  for (const part of parts) {
    if (part.removed) {
      lines.add(line);
      continue;
    }
    if (part.added) {
      for (let i = 0; i < part.count && lines.size < 120; i++) lines.add(line + i);
    }
    line += part.count;
    if (lines.size >= 120) break;
  }
  return [...lines];
}

function noteLocation(note, line) {
  if (!line) return {};
  return { line, anchor: require('../../shared/markdown-tools.cjs').makeReference(note, 'L' + line) };
}

function startServer({ library, port, token, writable, onChange, onActivity }) {
  const tokenize = (s) => createHash('sha256').update(String(s)).digest();
  const expected = tokenize('Bearer ' + token),
    sessions = new Map();
  function currentSessions() {
    const earliest = Date.now() - 15 * 60 * 1000;
    for (const [id, entry] of sessions) if (entry.lastSeen < earliest) sessions.delete(id);
    return [...sessions.values()]
      .filter((entry) => entry.client !== 't-note-self-test')
      .map(({ client, workspace, sessionKey, lastSeen }) => ({ client, workspace, sessionKey, lastSeen }));
  }
  // A display key groups activity without sharing the transport's session header.
  function activityFor(session, events) {
    return (action, id, detail = {}) => {
      const event = { sessionKey: session.sessionKey, workspace: session.workspace, ...detail };
      if (events) events.push({ action, id, event });
      else onActivity(action, id, session.client, event);
    };
  }
  function dispatch(name, params, session = { client: 'HTTP client' }) {
    const record = [
      'update_note',
      'patch_note',
      'create_note',
      'trash_note',
      'update_section',
      'toggle_task',
      'batch_update_notes',
    ].includes(name);
    if (!record || !writable()) return execute(name, params, activityFor(session));
    const events = [];
    const result = library.transaction(() => {
      const ids = Array.isArray(params?.ids) ? params.ids.slice(0, 100) : params?.id ? [params.id] : [];
      const before = new Map(ids.map((id) => [id, readActiveNote(library, id)]));
      const value = execute(name, params, activityFor(session, events));
      for (const { id, event } of events) {
        event.reviewId = library.command('agent.record', {
          id,
          before: before.get(id),
          action: name,
          client: session.client,
        });
        if (['patch_note', 'update_note'].includes(name)) {
          const old = before.get(id).body;
          if (value.body !== old) {
            const lines = changedLines(old, value.body);
            Object.assign(event, noteLocation(value, firstChange(old, value.body)), {
              version: value.version,
              lines,
            });
          }
        }
      }
      return value;
    });
    // Notify the UI only once the note and its corresponding review both exist.
    for (const { action, id, event } of events) onActivity(action, id, session.client, event);
    return result;
  }
  function execute(name, params, mark) {
    const t = apiTools.find((item) => item.name === name && (!item.writes || writable()));
    if (!t) throw Error('Unknown or disabled tool.');
    if (!params || typeof params !== 'object' || Array.isArray(params))
      throw Error('Expected an arguments object.');
    for (const k of t.inputSchema.required)
      if (
        !Object.hasOwn(params, k) ||
        (k !== 'content' && typeof params[k] === 'string' && !params[k].trim())
      )
        throw Error('Missing ' + k);
    for (const k of Object.keys(params)) {
      const spec = t.inputSchema.properties[k];
      if (!spec) throw Error('Unsupported field: ' + k);
      const v = params[k];
      if (
        (spec.enum && !spec.enum.includes(v)) ||
        (spec.type === 'string' && typeof v !== 'string') ||
        (spec.type === 'boolean' && typeof v !== 'boolean') ||
        (spec.type === 'number' && !Number.isFinite(v)) ||
        (spec.type === 'integer' && (!Number.isInteger(v) || v < spec.minimum || v > spec.maximum)) ||
        (spec.type === 'array' &&
          (!Array.isArray(v) ||
            (k === 'edits'
              ? v.length < 1 ||
                v.length > 100 ||
                v.some(
                  (edit) =>
                    !edit ||
                    typeof edit.find !== 'string' ||
                    typeof edit.replace !== 'string' ||
                    (Object.hasOwn(edit, 'replaceAll') && typeof edit.replaceAll !== 'boolean') ||
                    Object.keys(edit).some((key) => !Object.hasOwn(spec.items.properties, key)),
                )
              : v.some((x) => typeof x !== 'string'))))
      )
        throw Error('Invalid ' + k);
    }
    if (name === 'search_by_date') {
      const field = params.field || 'updatedAt';
      return library
        .loadCatalog()
        .notes.filter(
          (n) => !n.trashed && n[field] >= (params.from ?? 0) && n[field] <= (params.to ?? Infinity),
        )
        .sort((a, b) => b[field] - a[field])
        .slice(0, params.limit || 50);
    }
    if (name === 'get_note_diff') {
      const n = readActiveNote(library, params.id);
      const previous = library.command('revision.get', params);
      return {
        title: [previous.title, n.title],
        version: n.version,
        changes: require('diff').diffLines(previous.body, n.body, { timeout: 500 }) || null,
      };
    }
    if (name === 'get_related_notes') {
      readActiveNote(library, params.id);
      return library.command('note.related', params);
    }
    if (name === 'batch_update_notes') {
      if (!params.ids.length || params.ids.length > 100) throw Error('Select 1 to 100 notes.');
      for (const id of params.ids) readActiveNote(library, id);
      const out = library.command('note.bulk', params);
      for (const n of out) mark(name, n.id);
      return out.map((n) => ({ id: n.id, version: n.version }));
    }
    if (name === 'list_tasks') return library.command('task.list', { limit: 100, ...params });
    if (name === 'toggle_task') {
      const n = library.command('task.toggle', params);
      mark(name, n.id, { ...noteLocation(n, params.line), version: n.version, lines: [params.line] });
      return summarizeNote(n);
    }
    if (name === 'get_daily_note') return library.command('daily.get', params) || { found: false };
    if (name === 'list_decisions') {
      const n = readActiveNote(library, params.id);
      const decisions = require('../decisions.cjs').listDecisions(n.body);
      const first = decisions.find((d) => !d.selected) || decisions[0];
      mark('read_note', n.id, { operation: name, ...noteLocation(n, first?.line) });
      return { id: n.id, version: n.version, decisions };
    }
    if (['get_outline', 'get_section', 'update_section'].includes(name)) {
      const md = require('../../shared/markdown-tools.cjs');
      const n = readActiveNote(library, params.id);
      if (name === 'update_section') {
        const section = md.section(n.body, params);
        const body = md.changeSection(n.body, params, section);
        const saved = library.command('note.update', {
          id: n.id,
          body,
          expectedVersion: params.expectedVersion,
        });
        mark(name, n.id, {
          ...noteLocation(saved, section.line),
          version: saved.version,
          lines: changedLines(n.body, saved.body),
        });
        return { id: saved.id, version: saved.version };
      }
      const data =
        name === 'get_outline' ? { headings: md.scan(n.body).headings } : md.section(n.body, params);
      mark('read_note', n.id, { operation: name, ...noteLocation(n, data.line) });
      return { id: n.id, version: n.version, ...data };
    }
    if (name === 'patch_note') {
      const value = applyPatch(library, params);
      mark(name, value.id);
      return value;
    }
    if (name === 'trash_note') {
      readActiveNote(library, params.id);
      const [trashed] = library.command('note.trash', { id: params.id });
      mark(name, trashed.id);
      return trashed;
    }
    if (t.writes) {
      const cmd = {
        create_note: 'note.create',
        update_note: 'note.update',
        create_notebook: 'book.create',
        create_tag: 'tag.create',
      }[name];
      const value = library.command(cmd, params);
      mark(name, value.id);
      return value;
    }
    if (name === 'get_attachment') {
      const a = library.attachment(params.id);
      if (!a) throw Error('Attachment not found.');
      mark(name, a.id);
      return { id: a.id, mime: a.mime, name: a.name, data: a.data.toString('base64') };
    }
    if (name === 'list_notes') {
      return library.command('note.list', params);
    }
    if (name === 'read_note') {
      const n = readActiveNote(library, params.id);
      mark(name, n.id);
      return n;
    }
    if (name === 'get_backlinks') {
      readActiveNote(library, params.id);
      const links = library.command('note.backlinks', { id: params.id });
      return links.map((n) => summarizeNote(n));
    }
    if (name === 'list_revisions') {
      readActiveNote(library, params.id);
      const limit = params.limit || 20;
      return library
        .command('revision.list', { id: params.id })
        .slice(0, limit)
        .map((r) => ({
          id: r.id,
          noteId: r.noteId,
          createdAt: r.createdAt,
          title: r.snapshot?.title || '',
          excerpt: String(r.snapshot?.body || '').slice(0, 200),
          bodyLength: String(r.snapshot?.body || '').length,
        }));
    }
    if (name === 'search_notes') {
      const q = String(params.query || '').trim();
      const limit = params.limit || 30;
      if (!q) {
        return library.command('note.list', {
          bookId: params.bookId,
          tagId: params.tagId,
          status: params.status,
          limit,
        }).notes;
      }
      const hits = library.command('note.search', {
        query: q,
        bookId: params.bookId,
        tagId: params.tagId,
        status: params.status,
        limit,
      });
      const fetched = library.command('note.getMany', { ids: hits.map((h) => h.id) });
      const byId = new Map(fetched.map((n) => [n.id, n]));
      const out = [];
      for (const hit of hits) {
        const n = byId.get(hit.id);
        if (n && !n.trashed)
          out.push({
            ...summarizeNote(n, hit.snippet),
            ...(params.highlight !== false ? { matches: matchingLines(n, q) } : {}),
          });
      }
      return out;
    }
    if (name === 'list_notebooks') return library.command('book.list');
    if (name === 'list_tags') return library.command('tag.list');
    throw Error('Unknown or disabled tool.');
  }

  function listResources() {
    const recent = library.command('note.list', { limit: 50 }).notes;
    return [
      {
        uri: 't-note://notebooks',
        name: 'Notebooks',
        description: 'All notebooks and parent hierarchy in the local T-Note library.',
        mimeType: 'application/json',
      },
      {
        uri: 't-note://tags',
        name: 'Tags',
        description: 'All tags and colors in the local T-Note library.',
        mimeType: 'application/json',
      },
      ...recent.map((n) => ({
        uri: 't-note://note/' + encodeURIComponent(n.id),
        name: n.title || 'Untitled',
        description: n.excerpt || undefined,
        mimeType: 'text/markdown',
      })),
    ];
  }

  function readResource(uri, session) {
    const mark = activityFor(session);
    if (typeof uri !== 'string' || !uri) {
      const err = Error('Resource URI required.');
      err.rpcCode = -32602;
      throw err;
    }
    if (uri === 't-note://notebooks') {
      return {
        contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(library.command('book.list')) }],
      };
    }
    if (uri === 't-note://tags') {
      return {
        contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(library.command('tag.list')) }],
      };
    }
    const passage = /^t-note:\/\/note\/([^#]+)#(P[0-9a-f-]+v\d+)$/.exec(uri);
    if (passage) {
      const n = readActiveNote(library, decodeURIComponent(passage[1]));
      const result = require('../../shared/markdown-tools.cjs').resolveReference(n, passage[2]);
      mark('read_note', n.id, { anchor: passage[2], line: Number(result.anchor.slice(1).split('-')[0]) });
      return {
        contents: [
          {
            uri,
            mimeType: 'text/markdown',
            text: result.text,
            _meta: { version: n.version, moved: result.moved, changed: result.changed },
          },
        ],
      };
    }
    const noteUri = /^t-note:\/\/note\/([^#]+)(?:#L([1-9]\d*)(?:-L([1-9]\d*))?)?$/.exec(uri);
    if (noteUri) {
      let n, markdown;
      try {
        n = readActiveNote(library, decodeURIComponent(noteUri[1]));
        if (noteUri[2]) {
          const start = Number(noteUri[2]);
          const end = Number(noteUri[3] || noteUri[2]);
          const lines = n.body.split(/\r\n?|\n/);
          if (start > end || end > lines.length) throw Error('Missing line range.');
          markdown = lines.slice(start - 1, end).join('\n');
        } else {
          markdown = (n.title ? '# ' + n.title + '\n\n' : '') + (n.body || '');
        }
      } catch {
        const err = Error('Resource not found: ' + uri);
        err.rpcCode = -32002;
        throw err;
      }
      mark('read_note', n.id, noteLocation(n, Number(noteUri[2])));
      return {
        contents: [{ uri, mimeType: 'text/markdown', text: markdown }],
      };
    }
    const err = Error('Resource not found: ' + uri);
    err.rpcCode = -32002;
    throw err;
  }

  async function readBody(req) {
    const chunks = [];
    let n = 0;
    for await (const c of req) {
      n += c.length;
      if (n > 8 * 1024 * 1024) throw Error('Request too large.');
      chunks.push(c);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  const requestLogs = [];
  function recordLog(entry) {
    requestLogs.unshift({ id: randomUUID().slice(0, 8), time: Date.now(), ...entry });
    if (requestLogs.length > 150) requestLogs.length = 150;
  }
  function wantsSseOnly(req) {
    const accept = String(req.headers.accept || '').toLowerCase();
    return (
      accept.includes('text/event-stream') && !accept.includes('application/json') && !accept.includes('*/*')
    );
  }
  function send(res, status, value, { sse = false } = {}) {
    if (sse && status === 200 && value !== undefined) {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
      res.end('event: message\ndata: ' + JSON.stringify(value) + '\n\n');
      return;
    }
    res.writeHead(status, {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    res.end(value === undefined ? '' : JSON.stringify(value));
  }
  let boundPort = 0;
  const server = http.createServer(async (req, res) => {
    const startedAt = Date.now();
    let logDetail = '';
    const origSend = send;
    const reply = (status, value, detail = logDetail, opts = {}) => {
      const errorMsg =
        status >= 400
          ? String(value?.error?.message || value?.error || '')
          : value?.error?.message
            ? String(value.error.message)
            : value?.result?.isError
              ? String(value.result.content?.[0]?.text || 'Tool error')
              : '';
      recordLog({
        method: req.method || 'GET',
        path: String(req.url || '/').split('?')[0],
        status,
        ms: Math.max(0, Date.now() - startedAt),
        detail,
        error: errorMsg.slice(0, 180),
      });
      return origSend(res, status, value, opts);
    };
    try {
      const activePort = server.address()?.port || boundPort;
      if (!activePort) return reply(503, { error: 'Server shutting down.' });
      const host = '127.0.0.1:' + activePort;
      if (req.headers.host !== host && req.headers.host !== 'localhost:' + activePort)
        return reply(403, { error: 'Local host required.' });
      const clipper = 'chrome-extension://colincjclklafjgahhbadgllhhphddog';
      if (
        req.headers.origin &&
        !['http://' + host, 'http://localhost:' + activePort, clipper].includes(req.headers.origin)
      )
        return reply(403, { error: 'Origin refused.' });
      if (req.headers.origin === clipper) {
        res.setHeader('access-control-allow-origin', clipper);
        res.setHeader('vary', 'Origin');
        res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
        res.setHeader('access-control-allow-headers', 'Authorization, Content-Type');
        if (req.method === 'OPTIONS') return reply(204);
      }
      if (!timingSafeEqual(tokenize(req.headers.authorization || ''), expected))
        return reply(401, { error: 'Bearer token required.' });
      const url = new URL(req.url, 'http://' + host);
      if (url.pathname === '/mcp') {
        currentSessions();
        const sessionId = req.headers['mcp-session-id'],
          session = sessions.get(sessionId);
        if (sessionId && !session)
          return reply(404, { error: 'MCP session expired. Reinitialize the connection.' });
        if (req.method === 'DELETE' && session) {
          sessions.delete(sessionId);
          if (session.client !== 't-note-self-test') onChange({ type: 'settings' });
          return reply(200, {}, 'session:delete');
        }
        if (req.method !== 'POST') {
          res.setHeader('allow', 'POST, DELETE');
          return reply(405, { error: 'Use JSON-RPC POST.' });
        }
        if (session) session.lastSeen = Date.now();
        const msg = await readBody(req);
        if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string')
          return reply(400, {
            jsonrpc: '2.0',
            id: null,
            error: { code: -32600, message: 'Invalid request.' },
          });
        logDetail =
          msg.method === 'tools/call' && msg.params?.name
            ? 'tools/call · ' + String(msg.params.name)
            : msg.method === 'resources/read' && msg.params?.uri
              ? 'resources/read · ' + String(msg.params.uri)
              : msg.method;
        if (msg.id === undefined && msg.method.startsWith('notifications/')) return reply(202);
        const sse = wantsSseOnly(req);
        let result;
        if (session && !session.workspace) session.workspace = workspaceName(msg.params, req.headers);
        if (msg.method === 'initialize') {
          const client = String(msg.params?.clientInfo?.name || 'MCP client').slice(0, 80),
            key = randomUUID();
          sessions.set(key, {
            client,
            workspace: workspaceName(msg.params, req.headers),
            sessionKey: randomUUID(),
            lastSeen: Date.now(),
          });
          while (sessions.size > 64) {
            sessions.delete(sessions.keys().next().value);
          }
          res.setHeader('mcp-session-id', key);
          if (client !== 't-note-self-test') onChange({ type: 'settings' });
          const supported = ['2025-11-25', '2025-06-18', '2025-03-26'];
          result = {
            protocolVersion: supported.includes(msg.params?.protocolVersion)
              ? msg.params.protocolVersion
              : supported[0],
            serverInfo: { name: 't-note', version: '1.0.0' },
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
            },
          };
        } else if (msg.method === 'ping') {
          result = {};
        } else if (msg.method === 'tools/list') {
          result = { tools: apiTools.filter((t) => writable() || !t.writes).map(({ writes, ...t }) => t) };
        } else if (msg.method === 'tools/call') {
          try {
            const value = dispatch(
              msg.params?.name,
              msg.params?.arguments || {},
              session || { client: 'MCP client' },
            );
            result = { content: [{ type: 'text', text: JSON.stringify(value) }] };
          } catch (e) {
            result = { isError: true, content: [{ type: 'text', text: e.message }] };
          }
        } else if (msg.method === 'resources/list') {
          result = { resources: listResources() };
        } else if (msg.method === 'resources/templates/list') {
          result = {
            resourceTemplates: [
              {
                uriTemplate: 't-note://note/{id}',
                name: 'T-Note Markdown Note',
                description:
                  'Read a note by its stable ID as Markdown. Append #L2 or #L2-L5 to read specific body lines.',
                mimeType: 'text/markdown',
              },
            ],
          };
        } else if (msg.method === 'resources/read') {
          try {
            result = readResource(msg.params?.uri, session || { client: 'MCP client' });
          } catch (e) {
            return reply(
              200,
              {
                jsonrpc: '2.0',
                id: msg.id ?? null,
                error: { code: e.rpcCode || -32002, message: e.message },
              },
              logDetail,
              { sse },
            );
          }
        } else {
          return reply(
            200,
            {
              jsonrpc: '2.0',
              id: msg.id ?? null,
              error: { code: -32601, message: 'Unknown method.' },
            },
            logDetail,
            { sse },
          );
        }
        return reply(200, { jsonrpc: '2.0', id: msg.id ?? null, result }, logDetail, { sse });
      }
      if (req.method === 'GET') {
        const id = url.pathname.match(/^\/notes\/([^/]+)$/);
        if (id) return reply(200, dispatch('read_note', { id: decodeURIComponent(id[1]) }), 'read_note');
        if (url.pathname === '/notes')
          return reply(
            200,
            dispatch('search_notes', {
              query: url.searchParams.get('q') || '',
              highlight: url.searchParams.get('highlight') === 'true',
            }),
            'search_notes',
          );
        if (url.pathname === '/notebooks')
          return reply(200, dispatch('list_notebooks', {}), 'list_notebooks');
        if (url.pathname === '/tags') return reply(200, dispatch('list_tags', {}), 'list_tags');
      }
      if (req.method === 'POST' && url.pathname === '/notes')
        return reply(201, dispatch('create_note', await readBody(req)), 'create_note');
      return reply(404, { error: 'Unknown endpoint.' });
    } catch (e) {
      if (!res.headersSent) reply(400, { error: e.message });
      else res.end();
    }
  });
  server.requestTimeout = 15000;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      boundPort = server.address().port;
      resolve({
        port: boundPort,
        sessions: currentSessions,
        logs: () => requestLogs.slice(),
        clearLogs: () => {
          requestLogs.length = 0;
        },
        close: () =>
          new Promise((done) => {
            server.close(done);
            server.closeAllConnections();
          }),
      });
    });
  });
}
module.exports = { startServer };
