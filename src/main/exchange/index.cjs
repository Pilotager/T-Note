'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const noteExt = new Set(['.md', '.markdown', '.mdown', '.htm', '.html']);
const mimeByExt = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.tiff': 'image/tiff',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};
const htmlEscape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const slashPath = (p) => p.split(path.sep).join('/');
const encodePath = (p) => slashPath(p).split('/').map(encodeURIComponent).join('/');
const sameName = (s) => s.normalize('NFC').toLowerCase();

function safeName(name, fallback) {
  const cleaned = String(name || '')
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '-')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  let short = '';
  for (const char of cleaned) {
    if (Buffer.byteLength(short) + Buffer.byteLength(char) > 180) break;
    short += char;
  }
  return short || fallback;
}

function collectionScope(books, id) {
  if (!books.some((b) => b.id === id)) throw new Error('Notebook not found.');
  const selected = new Set([id]);
  let count;
  do {
    count = selected.size;
    for (const book of books) if (selected.has(book.parentId)) selected.add(book.id);
  } while (count !== selected.size);
  return selected;
}

// Rewrite link destinations while preserving the original Markdown, including code examples.
function rewriteLinks(markdown, rewrite, { bareLinks = false } = {}) {
  let fence = null;
  return markdown
    .split(/(?<=\n)/)
    .map((line) => {
      const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);
      if (marker) {
        if (!fence) fence = marker[1];
        else if (
          marker[1][0] === fence[0] &&
          marker[1].length >= fence.length &&
          line.slice(marker[0].length).trim() === ''
        )
          fence = null;
        return line;
      }
      if (fence || /^ {4}|^\t/.test(line)) return line;
      const rewriteOne = (dest, image) => {
        const url = dest.startsWith('<') ? dest.slice(1, -1) : dest;
        const next = rewrite(url, image);
        return next === url ? dest : next;
      };
      // Inline code is one token here, so links in a code span are left alone.
      return line.replace(
        /(`+)([^\n]*?)\1|(!?\[[^\]\n]*(?:\\\][^\]\n]*)*\]\(\s*)(<[^>\n]+>|(?:[^\s()\\]+|\\.|\([^()\n]*\))+)|^( {0,3}\[[^\]\n]+\]:\s*)(<[^>\n]+>|\S+)|(\b[a-z][a-z0-9+.-]*:\/\/(?:note[/:]|template\/|file[/:])[^\s<>()]+)/gi,
        (all, ticks, _code, prefix, url, ref, refurl, bare) => {
          if (bare) return bareLinks ? rewrite(bare, false) : bare;
          if (ticks) return all;
          if (ref) return ref + rewriteOne(refurl, true);
          return prefix + rewriteOne(url, prefix.startsWith('!'));
        },
      );
    })
    .join('');
}

function exportNotes(lib, directory, { format = 'markdown', noteIds, bookId } = {}) {
  if (!['markdown', 'html'].includes(format)) throw new Error('Unsupported export format.');
  const { notes, books } = lib.load();
  const ids = noteIds ? new Set(noteIds) : null;
  const scope = bookId ? collectionScope(books, bookId) : null;
  const selected = notes.filter(
    (n) => !n.trashed && (!ids || ids.has(n.id)) && (!scope || scope.has(n.bookId)),
  );
  const dest = fs.realpathSync(directory);
  if (!fs.statSync(dest).isDirectory()) throw new Error('Select an export folder.');
  const stage = fs.mkdtempSync(path.join(dest, '.t-note-export-'));
  const reserved = new Map(),
    bookPath = new Map(),
    locations = new Map(),
    assetPaths = new Map(),
    stagedFiles = [],
    createdFiles = [],
    createdFolders = [];
  const bookMap = new Map(books.map((b) => [b.id, b]));
  function reserve(parent, base, extension = '') {
    if (!reserved.has(parent)) {
      const actual = path.join(dest, parent);
      reserved.set(parent, new Set(fs.existsSync(actual) ? fs.readdirSync(actual).map(sameName) : []));
    }
    const taken = reserved.get(parent);
    let name = base + extension,
      ordinal = 2;
    while (taken.has(sameName(name))) name = base + ' (' + ordinal++ + ')' + extension;
    taken.add(sameName(name));
    return path.join(parent, name);
  }
  function ensureBook(id) {
    if (bookPath.has(id)) return bookPath.get(id);
    const book = bookMap.get(id);
    if (!book) throw new Error('Missing notebook in export.');
    const parent = book.parentId && book.id !== bookId ? ensureBook(book.parentId) : '';
    const relative = reserve(parent, safeName(book.name, 'Untitled Notebook'));
    fs.mkdirSync(path.join(stage, relative), { recursive: true });
    bookPath.set(id, relative);
    return relative;
  }
  function write(relative, bytes) {
    const filename = path.join(stage, relative);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, bytes);
    stagedFiles.push(relative);
  }
  function exportAsset(id, folder) {
    const asset = lib.attachment(id);
    if (!asset) throw new Error('Missing attachment ' + id);
    const key = folder + '\0' + id;
    if (!assetPaths.has(key)) {
      let assetDir = assetPaths.get(folder + '\0');
      if (!assetDir) {
        assetDir = reserve(folder, 'assets');
        assetPaths.set(folder + '\0', assetDir);
      }
      const name = safeName(asset.name, 'attachment'),
        ext = path.extname(name);
      const relative = reserve(assetDir, path.basename(name, ext), ext);
      write(relative, asset.data);
      assetPaths.set(key, relative);
    }
    return assetPaths.get(key);
  }
  try {
    if (!ids) for (const b of books) if (!scope || scope.has(b.id)) ensureBook(b.id);
    for (const n of selected) {
      const folder = ids ? '' : ensureBook(n.bookId);
      locations.set(
        n.id,
        reserve(folder, safeName(n.title, 'Untitled'), format === 'html' ? '.html' : '.md'),
      );
    }
    const render = format === 'html' ? require('markdown-it')({ html: false, linkify: false }) : null;
    for (const n of selected) {
      const relative = locations.get(n.id),
        folder = path.dirname(relative) === '.' ? '' : path.dirname(relative);
      const body = rewriteLinks(n.body, (url) => {
        const asset = url.match(/^t-note-asset:\/\/file\/([a-zA-Z0-9-]+)$/);
        if (asset) return encodePath(path.relative(folder || '.', exportAsset(asset[1], folder)));
        const target = url.match(/^t-note:\/\/note\/([^#?]+)(#.*)?$/);
        if (target && locations.has(target[1]))
          return encodePath(path.relative(folder || '.', locations.get(target[1]))) + (target[2] || '');
        return url;
      });
      const content = render
        ? '<!doctype html>\n<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
          htmlEscape(n.title) +
          '</title><style>body{max-width:48rem;margin:3rem auto;padding:0 1rem;font:16px/1.55 system-ui}img{max-width:100%}pre{overflow:auto}table{border-collapse:collapse}td,th{border:1px solid #aaa;padding:.35rem}</style></head><body><article>' +
          render.render(body) +
          '</article></body></html>'
        : body;
      write(relative, content);
    }
    const makeDestDir = (relative) => {
      if (!relative || relative === '.') return;
      const dir = path.join(dest, relative);
      if (createdFolders.includes(dir)) return;
      makeDestDir(path.dirname(relative));
      fs.mkdirSync(dir);
      createdFolders.push(dir);
    };
    for (const folder of bookPath.values()) makeDestDir(folder);
    for (const relative of stagedFiles) {
      makeDestDir(path.dirname(relative));
      const filename = path.join(dest, relative);
      fs.copyFileSync(path.join(stage, relative), filename, fs.constants.COPYFILE_EXCL);
      createdFiles.push(filename);
    }
    return { count: selected.length, paths: [...locations.values()].map((p) => path.join(dest, p)) };
  } catch (error) {
    for (const file of createdFiles.reverse())
      try {
        fs.unlinkSync(file);
      } catch {}
    for (const folder of createdFolders.reverse())
      try {
        fs.rmdirSync(folder);
      } catch {}
    throw error;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

function decodeEntities(str) {
  return String(str || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

function extractHtmlMetadata(raw) {
  const html = String(raw || '');
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = decodeEntities((titleMatch?.[1] || h1Match?.[1] || '').replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
  const metaContent = (name) => {
    const m =
      html.match(new RegExp('<meta[^>]+name=["\']' + name + '["\'][^>]+content=["\']([^"\']*)["\']', 'i')) ||
      html.match(new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]+name=["\']' + name + '["\']', 'i'));
    return m ? decodeEntities(m[1]).trim() : '';
  };
  const keywords = metaContent('keywords')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);
  const parseTs = (val) => {
    if (!val) return undefined;
    const ms = Date.parse(val);
    return Number.isFinite(ms) ? ms : undefined;
  };
  return {
    title,
    tags: keywords,
    createdAt: parseTs(metaContent('created') || metaContent('date')),
    updatedAt: parseTs(metaContent('updated') || metaContent('last-modified')),
  };
}

function importNotes(lib, paths, { bookId } = {}) {
  const roots = (Array.isArray(paths) ? paths : [paths]).map((p) => fs.realpathSync(p));
  const initial = lib.load();
  const rootBook = bookId ?? initial.prefs.defaultBookId ?? 'inbox';
  if (!initial.books.some((b) => b.id === rootBook)) throw new Error('Destination notebook not found.');
  const items = [],
    visited = new Set();
  function scan(file, root, base, directoryParts) {
    const st = fs.lstatSync(file);
    if (st.isSymbolicLink()) return;
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(file).sort()) {
        if (name.startsWith('.')) continue;
        const child = path.join(file, name);
        scan(
          child,
          root,
          base,
          fs.lstatSync(child).isDirectory() ? [...directoryParts, name] : directoryParts,
        );
      }
    } else if (st.isFile() && noteExt.has(path.extname(file).toLowerCase()) && !visited.has(file)) {
      items.push({ file, root, base, directoryParts });
      visited.add(file);
    }
  }
  for (const root of roots) {
    const base = fs.statSync(root).isDirectory() ? root : path.dirname(root);
    scan(root, root, base, []);
  }
  let turndown;
  function convertHtml(raw) {
    if (!turndown) {
      const Turndown = require('turndown');
      turndown = new Turndown({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
      turndown.use(require('turndown-plugin-gfm').gfm);
      turndown.remove(['script', 'style', 'head', 'noscript', 'template', 'iframe']);
    }
    return turndown.turndown(raw);
  }
  const dated = initial.books.slice();
  const existingTags = initial.tags.slice();
  return lib.transaction(() => {
    const pathsToNotes = new Map(),
      imported = [];
    function ensureTag(name) {
      const clean = String(name || '').trim();
      if (!clean) return null;
      let tag = existingTags.find((t) => sameName(t.name) === sameName(clean));
      if (!tag) {
        tag = lib.command('tag.create', { name: clean });
        existingTags.push(tag);
      }
      return tag.id;
    }
    function ensureFolder(parts) {
      let parentId = rootBook;
      for (const name of parts) {
        let book = dated.find((b) => b.parentId === parentId && sameName(b.name) === sameName(name));
        if (!book) {
          book = lib.command('book.create', { parentId, name });
          dated.push(book);
        }
        parentId = book.id;
      }
      return parentId;
    }
    // Allocate every ID before writing so forward links resolve without creating an empty revision.
    for (const item of items) {
      pathsToNotes.set(item.file, randomUUID());
    }
    for (const item of items) {
      const file = item.file,
        ext = path.extname(file).toLowerCase();
      const content = fs.readFileSync(file, 'utf8');
      const isHtml = ['.html', '.htm'].includes(ext);
      const htmlMeta = isHtml ? extractHtmlMetadata(content) : null;
      const markdown = isHtml ? convertHtml(content) : content;
      const body = rewriteLinks(markdown, (url, isImage) => {
        if (/^data:image\/(?:png|gif|jpe?g|webp|svg\+xml|avif);base64,/i.test(url) && isImage) {
          const [type, bytes] = url.split(',', 2),
            mime = type.slice(5, type.indexOf(';'));
          const extSuffix = mime === 'image/svg+xml' ? 'svg' : mime.split('/')[1];
          return lib.command('attachment.add', { name: 'image.' + extSuffix, mime, data: bytes }).url;
        }
        if (!url || /^(?:[a-z][a-z\d+.-]*:|[/#~])/i.test(url)) return url;
        let name;
        const [local, anchor] = url.split(/#(.*)/, 2);
        try {
          name = decodeURIComponent(local.replace(/\\([() ])/g, '$1'));
        } catch {
          return url;
        }
        if (!name) return url;
        let target;
        try {
          target = fs.realpathSync(path.resolve(path.dirname(file), name));
        } catch {
          return url;
        }
        if (pathsToNotes.has(target))
          return 't-note://note/' + pathsToNotes.get(target) + (anchor ? '#' + anchor : '');
        if (target !== item.base && !target.startsWith(item.base + path.sep)) return url;
        const mime = mimeByExt[path.extname(target).toLowerCase()];
        if (!mime || !fs.statSync(target).isFile()) return url;
        return lib.command('attachment.add', {
          name: path.basename(target),
          mime,
          data: fs.readFileSync(target),
        }).url;
      });
      const id = pathsToNotes.get(file);
      const tagIds = htmlMeta?.tags?.length
        ? [...new Set(htmlMeta.tags.map(ensureTag).filter(Boolean))]
        : undefined;
      lib.command('note.create', {
        id,
        body,
        title: htmlMeta?.title || path.basename(file, path.extname(file)),
        bookId: ensureFolder(item.directoryParts),
        ...(tagIds ? { tagIds } : {}),
        ...(htmlMeta?.createdAt ? { createdAt: htmlMeta.createdAt } : {}),
        ...(htmlMeta?.updatedAt ? { updatedAt: htmlMeta.updatedAt } : {}),
      });
      imported.push(id);
    }
    return { count: imported.length, ids: imported };
  });
}

function backupLibrary(lib, file) {
  const bytes = JSON.stringify(lib.dump());
  const temp = path.join(path.dirname(file), '.t-note-backup-' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600, flush: true });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return { path: file, bytes: Buffer.byteLength(bytes) };
}

function restoreLibrary(lib, file) {
  return lib.restore(JSON.parse(fs.readFileSync(file, 'utf8')));
}

module.exports = {
  exportNotes,
  importNotes,
  extractHtmlMetadata,
  backupLibrary,
  restoreLibrary,
  rewriteLinks,
};
