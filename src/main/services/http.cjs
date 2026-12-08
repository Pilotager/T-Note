'use strict';
const http = require('node:http');
const { timingSafeEqual, createHash, randomUUID } = require('node:crypto');
const str = { type: 'string' };
const bool = { type: 'boolean' };
const tags = { type: 'array', items: str };
const baseFields = {
  title: str,
  body: str,
  bookId: str,
  tagIds: tags,
  status: { enum: ['none', 'active', 'onHold', 'completed', 'dropped'] },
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
const apiTools = [
  tool('search_notes', 'Search titles and Markdown bodies in the local T-Note library.', {
    query: str,
    bookId: str,
    tagId: str,
    status: str,
    limit: { type: 'integer', minimum: 1, maximum: 100 },
  }),
  tool('read_note', 'Read a Markdown note by its stable ID.', { id: str }, ['id']),
  tool('list_notebooks', 'List notebooks, including their parent IDs.', {}),
  tool('list_tags', 'List tags and their colors.', {}),
  tool('get_attachment', 'Read an attachment by its stable ID.', { id: str }, ['id']),
  tool('create_note', 'Create a Markdown note.', baseFields, [], true),
  tool(
    'update_note',
    'Update specified fields on a note.',
    { id: str, ...baseFields, expectedUpdatedAt: { type: 'number' } },
    ['id'],
    true,
  ),
  tool(
    'create_notebook',
    'Create a notebook, optionally under a parent.',
    { name: str, parentId: str },
    ['name'],
    true,
  ),
  tool('create_tag', 'Create or find a tag.', { name: str, color: str }, ['name'], true),
];
function startServer({ library, port, token, writable, onChange, onActivity }) {
  const tokenize = (s) => createHash('sha256').update(String(s)).digest();
  const expected = tokenize('Bearer ' + token),
    sessions = new Map();
  function currentSessions() {
    const earliest = Date.now() - 15 * 60 * 1000;
    for (const [id, entry] of sessions) if (entry.lastSeen < earliest) sessions.delete(id);
    return [...sessions.values()].map(({ client, lastSeen }) => ({ client, lastSeen }));
  }
  function dispatch(name, params, client = 'HTTP client') {
    const t = apiTools.find((t) => t.name === name && (!t.writes || writable()));
    if (!t) throw Error('Unknown or disabled tool.');
    if (!params || typeof params !== 'object' || Array.isArray(params))
      throw Error('Expected an arguments object.');
    for (const k of t.inputSchema.required)
      if (typeof params[k] !== 'string' || !params[k].trim()) throw Error('Missing ' + k);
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
        (spec.type === 'array' && (!Array.isArray(v) || v.some((x) => typeof x !== 'string')))
      )
        throw Error('Invalid ' + k);
    }
    if (t.writes) {
      const cmd = {
        create_note: 'note.create',
        update_note: 'note.update',
        create_notebook: 'book.create',
        create_tag: 'tag.create',
      }[name];
      const value = library.command(cmd, params);
      onActivity(name, value.id, client);
      return value;
    }
    if (name === 'get_attachment') {
      const a = library.attachment(params.id);
      if (!a) throw Error('Attachment not found.');
      onActivity(name, a.id, client);
      return { id: a.id, mime: a.mime, name: a.name, data: a.data.toString('base64') };
    }
    const snapshot = library.load();
    if (name === 'list_notebooks') return snapshot.books;
    if (name === 'list_tags') return snapshot.tags;
    if (name === 'read_note') {
      const n = snapshot.notes.find((n) => n.id === params.id && !n.trashed);
      if (!n) throw Error('Note not found.');
      onActivity(name, n.id, client);
      return n;
    }
    const keywords = (params.query || '').toLowerCase().split(/\s+/).filter(Boolean);
    const items = snapshot.notes.filter(
      (n) =>
        !n.trashed &&
        (!params.bookId || n.bookId === params.bookId) &&
        (!params.tagId || n.tagIds.includes(params.tagId)) &&
        (!params.status || n.status === params.status) &&
        keywords.every((q) => (n.title + ' ' + n.body).toLowerCase().includes(q)),
    );
    return items
      .slice(0, params.limit || 30)
      .map(({ body, ...n }) => ({ ...n, excerpt: body.slice(0, 200) }));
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
  function send(res, status, value) {
    res.writeHead(status, {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    res.end(value === undefined ? '' : JSON.stringify(value));
  }
  const server = http.createServer(async (req, res) => {
    const startedAt = Date.now();
    let logDetail = '';
    const origSend = send;
    const reply = (status, value, detail = logDetail) => {
      const errorMsg =
        status >= 400
          ? String(value?.error?.message || value?.error || '')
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
      return origSend(res, status, value);
    };
    const host = '127.0.0.1:' + server.address().port;
    if (req.headers.host !== host && req.headers.host !== 'localhost:' + server.address().port)
      return reply(403, { error: 'Local host required.' });
    const clipper = 'chrome-extension://colincjclklafjgahhbadgllhhphddog';
    if (
      req.headers.origin &&
      !['http://' + host, 'http://localhost:' + server.address().port, clipper].includes(req.headers.origin)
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
    try {
      const url = new URL(req.url, 'http://' + host);
      if (url.pathname === '/mcp') {
        currentSessions();
        const sessionId = req.headers['mcp-session-id'],
          session = sessions.get(sessionId);
        if (sessionId && !session)
          return reply(404, { error: 'MCP session expired. Reinitialize the connection.' });
        if (req.method === 'DELETE' && session) {
          sessions.delete(sessionId);
          onChange({ type: 'settings' });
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
            : msg.method;
        if (msg.id === undefined && msg.method.startsWith('notifications/')) return reply(202);
        let result;
        if (msg.method === 'initialize') {
          const client = String(msg.params?.clientInfo?.name || 'MCP client').slice(0, 80),
            key = randomUUID();
          sessions.set(key, { client, lastSeen: Date.now() });
          res.setHeader('mcp-session-id', key);
          onChange({ type: 'settings' });
          const supported = ['2025-11-25', '2025-06-18', '2025-03-26'];
          result = {
            protocolVersion: supported.includes(msg.params?.protocolVersion)
              ? msg.params.protocolVersion
              : supported[0],
            serverInfo: { name: 't-note', version: '1.0.0' },
            capabilities: { tools: { listChanged: false } },
          };
        } else if (msg.method === 'ping') result = {};
        else if (msg.method === 'tools/list')
          result = { tools: apiTools.filter((t) => writable() || !t.writes).map(({ writes, ...t }) => t) };
        else if (msg.method === 'tools/call') {
          try {
            const value = dispatch(
              msg.params?.name,
              msg.params?.arguments || {},
              session?.client || 'MCP client',
            );
            result = { content: [{ type: 'text', text: JSON.stringify(value) }] };
          } catch (e) {
            result = { isError: true, content: [{ type: 'text', text: e.message }] };
          }
        } else
          return reply(200, {
            jsonrpc: '2.0',
            id: msg.id ?? null,
            error: { code: -32601, message: 'Unknown method.' },
          });
        return reply(200, { jsonrpc: '2.0', id: msg.id ?? null, result });
      }
      if (req.method === 'GET') {
        const id = url.pathname.match(/^\/notes\/([^/]+)$/);
        if (id) return reply(200, dispatch('read_note', { id: decodeURIComponent(id[1]) }), 'read_note');
        if (url.pathname === '/notes')
          return reply(
            200,
            dispatch('search_notes', { query: url.searchParams.get('q') || '' }),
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
      resolve({
        port: server.address().port,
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
