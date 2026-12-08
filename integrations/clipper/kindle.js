export function parseClippings(raw) {
  const found = [];
  for (const entry of raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split(/^={8,}\s*$/m)) {
    const lines = entry.trim().split('\n');
    if (lines.length < 3) continue;
    const [title, kind, ...body] = lines,
      text = body.join('\n').trim();
    if (!text || !title) continue;
    if (/bookmark|书签|書籤|ブックマーク|lesezeichen|marcador/i.test(kind)) continue;
    found.push({ title: title.trim(), text, source: kind.trim().replace(/^-\s*/, '') });
  }
  if (!found.length) throw new Error('This file contains no readable Kindle highlights.');
  return found;
}
async function digest(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
export async function saveHighlights(items, bookId, config, request, storage) {
  const grouped = new Map();
  let saved = 0;
  for (const entry of items) {
    if (!grouped.has(entry.title)) grouped.set(entry.title, []);
    grouped.get(entry.title).push(entry);
  }
  for (const [title, entries] of grouped) {
    const key = 'kindle-' + (await digest([config.port, bookId, title].join('\n')));
    const prior = (await storage.get(key))[key] || { seen: [], noteId: null };
    const seen = new Set(prior.seen),
      fresh = [];
    for (const entry of entries) {
      const id = await digest(entry.text.normalize('NFC').replace(/\s+/g, ' ').trim());
      if (!seen.has(id)) {
        seen.add(id);
        fresh.push(entry);
      }
    }
    if (!fresh.length) continue;
    const block = fresh
      .map((e) => {
        const quote = e.text
          .split('\n')
          .map((line) => '> ' + line)
          .join('\n');
        return quote + (e.source ? '\n\n' + e.source : '');
      })
      .join('\n\n---\n\n');
    let note;
    if (prior.noteId) {
      let current;
      try {
        current = await request(config, '/notes/' + encodeURIComponent(prior.noteId));
      } catch (e) {
        if (!/not found/i.test(e.message)) throw e;
      }
      if (current) {
        const rpc = await request(config, '/mcp', {
          method: 'POST',
          data: {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: {
              name: 'update_note',
              arguments: {
                id: current.id,
                expectedUpdatedAt: current.updatedAt,
                body: current.body + '\n\n---\n\n' + block,
              },
            },
          },
        });
        if (rpc.error || rpc.result?.isError) throw new Error(rpc.error?.message || rpc.result.content[0].text);
        note = JSON.parse(rpc.result.content[0].text);
      }
    }
    if (!note) note = await request(config, '/notes', { method: 'POST', data: { title, body: block, bookId } });
    await storage.set({ [key]: { seen: [...seen], noteId: note.id } });
    saved += fresh.length;
  }
  return saved;
}
