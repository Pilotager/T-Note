'use strict';

const { serviceURL } = require('./sync.cjs');

async function publishNote({ payload, remove, config, library, readSecret, fetcher, profileName }) {
  if (!config.davURL || !config.publicURL)
    throw Error('Configure WebDAV publishing in Preferences → Sharing.');
  let note = null;
  try {
    note = library.command('note.get', { id: payload.id });
  } catch {}
  if (!note || note.trashed) throw Error('Note not found.');
  const suffix = '-' + encodeURIComponent(note.id) + '.html';
  let name = 't-note' + suffix;
  const base = serviceURL(config.davURL);
  const headers = { 'content-type': 'text/html; charset=utf-8' };
  if (config.davUser)
    headers.authorization =
      'Basic ' + Buffer.from(config.davUser + ':' + readSecret('davPassword')).toString('base64');
  if (profileName && profileName !== 'T-Note') {
    const previous = profileName.toLowerCase() + suffix;
    const check = await fetcher(base + '/' + previous, {
      method: 'HEAD', headers, redirect: 'error', signal: AbortSignal.timeout(30000),
    });
    if (check.ok) name = previous;
    else if (check.status !== 404) throw Error('Publishing server returned HTTP ' + check.status + '.');
  }
  const endpoint = base + '/' + name;
  const url = serviceURL(config.publicURL) + '/' + name;
  let body;
  if (!remove) {
    const md = require('markdown-it')({ html: false, linkify: true });
    const original = md.renderer.rules.image;
    md.renderer.rules.image = (tokens, idx, ...args) => {
      const src = tokens[idx].attrGet('src') || '';
      const match = src.match(/^t-note-asset:\/\/file\/([a-f\d]+)$/);
      if (match) {
        const att = library.attachment(match[1]);
        if (att && /^image\/(png|jpeg|gif|webp|avif)$/i.test(att.mime))
          tokens[idx].attrSet('src', 'data:' + att.mime + ';base64,' + att.data.toString('base64'));
      }
      return original(tokens, idx, ...args);
    };
    const title = md.utils.escapeHtml(note.title || 'Untitled');
    body =
      '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'"><title>' +
      title +
      '</title><style>body{max-width:48rem;margin:3rem auto;padding:0 1.25rem;font:16px/1.7 system-ui;color:#242936}img{max-width:100%}pre{overflow:auto;padding:1rem;background:#f1f2f5}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:.4rem}blockquote{margin-left:0;border-left:3px solid #aaa;padding-left:1rem}</style></head><body><h1>' +
      title +
      '</h1>' +
      md.render(note.body) +
      '</body></html>';
  }
  const response = await fetcher(endpoint, {
    method: remove ? 'DELETE' : 'PUT',
    headers,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok && !(remove && response.status === 404))
    throw Error('Publishing server returned HTTP ' + response.status + '.');
  return remove ? { removed: true } : { url };
}

module.exports = { publishNote };
