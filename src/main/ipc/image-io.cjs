'use strict';

const path = require('node:path');

const EXT_BY_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
};

async function resolveImageData(src, lib) {
  const url = String(src || '').trim();
  if (!url) throw Error('No image source.');
  const asset = url.match(/^t-note-asset:\/\/file\/([a-zA-Z0-9-]+)$/);
  if (asset) {
    const item = lib.attachment(asset[1]);
    if (!item) throw Error('Image attachment not found.');
    return {
      buffer: Buffer.isBuffer(item.data) ? item.data : Buffer.from(item.data),
      mime: item.mime || 'image/png',
      name: item.name || 'image' + (EXT_BY_MIME[item.mime] || '.png'),
    };
  }
  const dataUri = url.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/s);
  if (dataUri) {
    const mime = dataUri[1].toLowerCase();
    return {
      buffer: Buffer.from(dataUri[2], 'base64'),
      mime,
      name: 'image' + (EXT_BY_MIME[mime] || '.png'),
    };
  }
  if (/^https?:\/\//i.test(url)) {
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw Error('Image download returned HTTP ' + res.status);
    const arr = await res.arrayBuffer();
    if (arr.byteLength > 25 * 1024 * 1024) throw Error('Image exceeds 25 MB limit.');
    const mime = (res.headers.get('content-type') || 'image/png').split(';')[0].trim().toLowerCase();
    const pathname = new URL(url).pathname;
    const base = path.basename(pathname) || 'image' + (EXT_BY_MIME[mime] || '.png');
    return { buffer: Buffer.from(arr), mime, name: base };
  }
  throw Error('Unsupported image URL.');
}

module.exports = { resolveImageData, EXT_BY_MIME };
