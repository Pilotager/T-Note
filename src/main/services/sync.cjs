'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { mergeBodyLines } = require('../storage/three-way-merge.cjs');

const kinds = ['books', 'tags', 'notes', 'attachments'];
const { translateNoteLinks } = require('../storage/library.cjs');
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ':' + canonical(value[key]))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}
const same = (a, b) => canonical(a) === canonical(b);
const syncKeyCache = new Map();
function deriveSyncKey(passphrase, salt) {
  const cacheKey = passphrase + '\0' + salt;
  const cached = syncKeyCache.get(cacheKey);
  if (cached) return Promise.resolve(cached);
  return new Promise((resolve, reject) => {
    crypto.scrypt(passphrase, Buffer.from(salt, 'base64'), 32, (err, derived) => {
      if (err) return reject(err);
      syncKeyCache.set(cacheKey, derived);
      if (syncKeyCache.size > 8) syncKeyCache.delete(syncKeyCache.keys().next().value);
      resolve(derived);
    });
  });
}
async function runConcurrent(items, limit, fn) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}
function atomicFile(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  const payload = typeof value === 'string' ? value : JSON.stringify(value);
  try {
    fs.writeFileSync(temp, payload, { mode: 0o600, flush: true });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}
function dataOf(snapshot) {
  return Object.fromEntries(
    kinds.map((k) => [k, [...(snapshot[k] || [])].sort((a, b) => a.id.localeCompare(b.id))]),
  );
}
function mergeRecords(base, left, right) {
  const result = {},
    conflicts = [];
  for (const kind of kinds) {
    const [B, L, R] = [base, left, right].map((d) => new Map((d[kind] || []).map((x) => [x.id, x])));
    const out = new Map();
    for (const id of new Set([...L.keys(), ...R.keys()])) {
      const b = B.get(id),
        l = L.get(id),
        r = R.get(id);
      let item;
      if (same(l, r)) item = l;
      else if (same(l, b)) item = r;
      else if (same(r, b)) item = l;
      else if (!l || !r)
        item = l || r; // A concurrent edit survives a hard deletion.
      else if (kind === 'notes') {
        item = { ...r };
        let conflict = false;
        for (const key of ['title', 'body', 'bookId', 'status', 'pinned', 'trashed']) {
          if (same(l[key], r[key]) || same(l[key], b?.[key])) continue;
          if (same(r[key], b?.[key])) item[key] = l[key];
          else if (key === 'body' && typeof b?.body === 'string') {
            const mergedBody = mergeBodyLines(b.body, l.body, r.body);
            if (mergedBody.conflict) conflict = true;
            else item.body = mergedBody.body;
          } else conflict = true;
        }
        const oldTags = new Set(b?.tagIds || []);
        item.tagIds = [...new Set([...l.tagIds, ...r.tagIds])].filter(
          (t) => !oldTags.has(t) || (l.tagIds.includes(t) && r.tagIds.includes(t)),
        );
        item.updatedAt = Math.max(l.updatedAt, r.updatedAt);
        if (conflict)
          conflicts.push({
            ...l,
            id: 'conflict-' + hash(canonical([id, l])).slice(0, 32),
            title: (l.title || 'Untitled') + ' (conflict copy)',
            trashed: false,
          });
      } else {
        item = r;
      }
      if (item) out.set(id, { ...item });
    }
    if (kind === 'notes') for (const note of conflicts) out.set(note.id, note);
    result[kind] = [...out.values()];
  }
  const books = new Map(result.books.map((b) => [b.id, b]));
  for (const book of result.books) {
    const seen = new Set([book.id]);
    let parent = book.parentId;
    while (parent != null) {
      if (!books.has(parent) || seen.has(parent)) {
        book.parentId = null;
        break;
      }
      seen.add(parent);
      parent = books.get(parent).parentId;
    }
  }
  const tags = new Map(),
    redirect = new Map();
  result.tags = result.tags
    .sort((a, b) => a.id.localeCompare(b.id))
    .filter((t) => {
      const key = t.name.toLowerCase();
      if (tags.has(key)) {
        redirect.set(t.id, tags.get(key));
        return false;
      }
      tags.set(key, t.id);
      return true;
    });
  const tagIds = new Set(tags.values());
  for (const n of result.notes) {
    if (!books.has(n.bookId)) n.bookId = 'inbox';
    n.tagIds = [...new Set(n.tagIds.map((t) => redirect.get(t) || t).filter((t) => tagIds.has(t)))];
  }
  return dataOf(result);
}
function encode(data, key) {
  const iv = crypto.randomBytes(12),
    cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(canonical(data))), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}
function decode(bytes, key) {
  const cipher = crypto.createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'));
}
function serviceURL(value) {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    throw Error('Use HTTPS for a remote service, or HTTP on localhost.');
  if (url.username || url.password || url.search || url.hash)
    throw Error('Enter credentials separately from the service URL.');
  return url.toString().replace(/\/+$/, '');
}
async function syncLibrary({ library, settings, secrets, directory, fetcher = fetch }) {
  const url = serviceURL(settings.couchURL);
  if (new URL(url).pathname === '/')
    throw Error('Enter the URL of an existing CouchDB database, including its database name.');
  if (!secrets.syncKey) throw Error('Enter the same sync passphrase on every Mac.');
  const checkpoint = path.join(directory, 'sync', hash(url) + '.json');
  const cached = fs.existsSync(checkpoint)
    ? JSON.parse(fs.readFileSync(checkpoint, 'utf8'))
    : { data: dataOf({}) };
  const headers = { 'content-type': 'application/json' };
  if (settings.couchUser)
    headers.authorization =
      'Basic ' + Buffer.from(settings.couchUser + ':' + (secrets.couchPassword || '')).toString('base64');
  async function request(id, method = 'GET', body) {
    const response = await fetcher(url + '/' + encodeURIComponent(id), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(25000),
    });
    if (!response.ok && ![404, 409].includes(response.status))
      throw Error('CouchDB returned HTTP ' + response.status + '.');
    return { status: response.status, body: await response.json() };
  }
  // A renamed client must join the existing encrypted index, including on a new device.
  let manifestId = cached.manifestId || 't-note-sync-v1';
  let head = await request(manifestId);
  if (head.status === 404 && !cached.manifestId) {
    const found = await request('_find', 'POST', {
      selector: {
        _id: { $regex: '^[a-z][a-z0-9-]*note-sync-v1$' },
        index: { $exists: true },
        salt: { $exists: true },
      },
      fields: ['_id'],
      limit: 2,
    });
    if (found.status !== 200 || !Array.isArray(found.body.docs))
      throw Error('Could not read the sync index.');
    const indexes = found.body.docs;
    if (indexes.length > 1) throw Error('The remote database contains multiple sync indexes.');
    if (indexes.length) {
      manifestId = indexes[0]._id;
      head = await request(manifestId);
    }
  }
  const namespace = /^([a-z][a-z0-9-]*note)-sync-v1$/.exec(manifestId)?.[1];
  if (!namespace) throw Error('Invalid sync index identifier.');
  const identity = namespace === 't-note' ? 'T-Note' : namespace[0].toUpperCase() + namespace.slice(1);
  const blobPrefix = namespace + '-blob-';
  function wireData(snapshot) {
    const notes = snapshot.notes.map((note) => translateNoteLinks(note, 't-note', namespace));
    return dataOf({ ...snapshot, notes });
  }
  const baseline = library.mutationSeq?.();
  const initial = wireData(library.dumpLight ? library.dumpLight() : library.dump());
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) head = await request(manifestId);
    const exists = head.status === 200;
    if (!exists && head.status !== 404) throw Error('Could not read the sync index.');
    if (!exists && cached.revision)
      throw Error(
        'The remote sync index disappeared. Restore the server database or choose another database.',
      );
    if (exists && head.body.type !== namespace + '-v2')
      throw Error('The remote database contains an incompatible sync index.');
    const salt = exists ? head.body.salt : crypto.randomBytes(16).toString('base64');
    const key = await deriveSyncKey(secrets.syncKey, salt);
    const blobKey = crypto
      .createHmac('sha256', key)
      .update(identity + ' record identity')
      .digest();
    const recordId = (bytes) => blobPrefix + crypto.createHmac('sha256', blobKey).update(bytes).digest('hex');
    function splitRecord(record) {
      const json = Buffer.from(canonical(record)),
        fragments = [];
      for (let off = 0; off < json.length; off += 512 * 1024) {
        const bytes = json.subarray(off, off + 512 * 1024);
        fragments.push({ id: recordId(bytes), bytes });
      }
      return fragments;
    }
    let remoteIndex = {};
    if (exists) {
      try {
        remoteIndex = decode(Buffer.from(head.body.index, 'base64'), key);
      } catch {
        throw Error('The sync passphrase is incorrect, or the remote sync index is damaged.');
      }
      if (!kinds.every((k) => Array.isArray(remoteIndex[k]))) throw Error('Unsupported remote sync index.');
    }
    let remote = dataOf({});
    if (exists && cached.revision === head.body._rev) remote = cached.data;
    else if (exists) {
      // A local baseline can supply known objects without a round trip for every note.
      const existingFragments = new Map();
      for (const snapshot of [cached.data, initial])
        for (const k of kinds)
          for (const obj of snapshot[k]) {
            for (const frag of splitRecord(obj)) existingFragments.set(frag.id, frag.bytes);
          }
      const missingIds = [];
      const seenMissing = new Set();
      for (const k of kinds) {
        for (const entry of remoteIndex[k]) {
          if (!Array.isArray(entry) || !entry.length) throw Error('Invalid entry in the remote sync index.');
          for (const id of entry) {
            if (
              typeof id !== 'string' ||
              !id.startsWith(blobPrefix) ||
              !/^[0-9a-f]{64}$/.test(id.slice(blobPrefix.length))
            )
              throw Error('Invalid record identifier.');
            if (!existingFragments.has(id) && !seenMissing.has(id)) {
              seenMissing.add(id);
              missingIds.push(id);
            }
          }
        }
      }
      await runConcurrent(missingIds, 6, async (id) => {
        const doc = await request(id);
        if (doc.status !== 200 || typeof doc.body.data !== 'string')
          throw Error('The remote library is incomplete.');
        const bytes = Buffer.from(decode(Buffer.from(doc.body.data, 'base64'), key), 'base64');
        if (recordId(bytes) !== id) throw Error('Sync record checksum mismatch.');
        existingFragments.set(id, bytes);
      });
      for (const k of kinds) {
        for (const entry of remoteIndex[k]) {
          const data = entry.map((id) => existingFragments.get(id));
          remote[k].push(JSON.parse(Buffer.concat(data).toString('utf8')));
        }
      }
      remote = dataOf(remote);
    }
    const combined = mergeRecords(cached.data, initial, remote);
    let rev = head.body._rev;
    if (!exists || !same(combined, remote)) {
      const known = new Set(kinds.flatMap((k) => (remoteIndex[k] || []).flat())),
        nextIndex = {},
        toUpload = [];
      for (const k of kinds) {
        nextIndex[k] = [];
        for (const item of combined[k]) {
          const pieces = splitRecord(item);
          for (const piece of pieces) {
            if (known.has(piece.id)) continue;
            known.add(piece.id);
            toUpload.push(piece);
          }
          nextIndex[k].push(pieces.map((p) => p.id));
        }
      }
      await runConcurrent(toUpload, 6, async ({ id, bytes }) => {
        const payload = encode(bytes.toString('base64'), key).toString('base64');
        const response = await request(id, 'PUT', { data: payload });
        if (![201, 202, 409].includes(response.status))
          throw Error('Could not write to CouchDB. Verify the database exists and is writable.');
      });
      const next = {
        type: namespace + '-v2',
        salt,
        index: encode(nextIndex, key).toString('base64'),
        ...(exists ? { _rev: head.body._rev } : {}),
      };
      const commit = await request(manifestId, 'PUT', next);
      if (commit.status === 409) continue;
      if (!commit.body.ok) throw Error('Could not commit the sync index.');
      rev = commit.body.rev;
    }
    const unchanged = baseline != null && baseline === library.mutationSeq();
    const localBefore = unchanged
      ? initial
      : wireData(library.dumpLight ? library.dumpLight() : library.dump());
    const localAfter = unchanged ? combined : mergeRecords(initial, localBefore, combined);
    if (
      library.applySyncChanges &&
      same(localBefore.books, localAfter.books) &&
      same(localBefore.tags, localAfter.tags)
    ) {
      const changes = {};
      for (const kind of ['notes', 'attachments']) {
        const old = new Map(localBefore[kind].map((r) => [r.id, r]));
        const changed = [];
        for (const row of localAfter[kind]) {
          const prev = old.get(row.id);
          if (!prev || (kind === 'notes' && !same(row, prev))) changed.push(row);
          old.delete(row.id);
        }
        changes[kind] = { changed, removed: [...old.keys()] };
      }
      library.applySyncChanges(changes, namespace);
    } else if (!same(localAfter, localBefore)) {
      const current = library.dump();
      const liveIds = new Set(localAfter.notes.map((n) => n.id));
      const afterById = new Map(localAfter.notes.map((n) => [n.id, n]));
      const revisions = current.revisions.filter((r) => liveIds.has(r.noteId));
      for (const note of localBefore.notes)
        if (afterById.has(note.id) && !same(note, afterById.get(note.id)))
          revisions.push({
            id: crypto.randomUUID(),
            noteId: note.id,
            createdAt: note.updatedAt,
            snapshot: note,
          });
      library.restore({ ...current, ...localAfter, format: namespace + '-library', revisions });
    }
    if (cached.revision !== rev || !same(cached.data, combined) || !fs.existsSync(checkpoint)) {
      atomicFile(checkpoint, { manifestId, revision: rev, data: combined });
    }
    return { notes: combined.notes.length, time: Date.now() };
  }
  throw Error('The database changed during sync. Try again.');
}
function resetSyncCheckpoint(directory, couchURL) {
  if (!couchURL) return false;
  const url = serviceURL(couchURL);
  const checkpoint = path.join(directory, 'sync', hash(url) + '.json');
  if (fs.existsSync(checkpoint)) {
    fs.rmSync(checkpoint, { force: true });
    return true;
  }
  return false;
}

async function diagnoseEndpoints({ settings = {}, secrets = {}, fetcher = fetch }) {
  const targets = [];
  if (settings.couchURL) {
    const headers = {};
    if (settings.couchUser || secrets.couchPassword) {
      headers.authorization =
        'Basic ' +
        Buffer.from((settings.couchUser || '') + ':' + (secrets.couchPassword || '')).toString('base64');
    }
    targets.push({ name: 'CouchDB Sync', url: serviceURL(settings.couchURL), headers });
  }
  if (settings.aiEnabled && settings.aiURL) {
    targets.push({ name: 'AI Endpoint', url: serviceURL(settings.aiURL), headers: {} });
  }
  if (settings.davURL) {
    targets.push({ name: 'WebDAV Publishing', url: serviceURL(settings.davURL), headers: {} });
  }
  const results = [];
  for (const t of targets) {
    const start = Date.now();
    try {
      const res = await fetcher(t.url, {
        method: 'GET',
        headers: t.headers,
        signal: AbortSignal.timeout(8000),
      });
      const ms = Date.now() - start;
      results.push({
        name: t.name,
        url: t.url,
        ok: res.status >= 200 && res.status < 500,
        status: res.status,
        ms,
        detail: res.status >= 200 && res.status < 300 ? 'Reachable' : 'HTTP ' + res.status,
      });
    } catch (err) {
      results.push({
        name: t.name,
        url: t.url,
        ok: false,
        status: 0,
        ms: Date.now() - start,
        detail: err.message || String(err),
      });
    }
  }
  return results;
}

module.exports = {
  syncLibrary,
  mergeRecords,
  dataOf,
  serviceURL,
  atomicFile,
  resetSyncCheckpoint,
  diagnoseEndpoints,
};
