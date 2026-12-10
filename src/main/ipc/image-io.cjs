'use strict';

const path = require('node:path');
const { fetchPublicUrl } = require('../services/safe-url.cjs');

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const EXT_BY_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
};

async function readBoundedBuffer(res, maxBytes) {
  const declared = Number(res.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    res.body?.cancel?.().catch(() => {});
    throw Error('Image exceeds 25 MB limit.');
  }
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw Error('Image exceeds 25 MB limit.');
        }
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
      }
      return Buffer.concat(chunks, total);
    } catch (err) {
      reader.cancel().catch(() => {});
      throw err;
    }
  }
  const arr = await res.arrayBuffer();
  if (arr.byteLength > maxBytes) throw Error('Image exceeds 25 MB limit.');
  return Buffer.from(arr);
}

async function resolveImageData(src, lib, fetcher = fetch) {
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
    const res = await fetchPublicUrl(url, { signal: AbortSignal.timeout(12000) }, fetcher);
    if (!res.ok) throw Error('Image download returned HTTP ' + res.status);
    const buffer = await readBoundedBuffer(res, MAX_IMAGE_BYTES);
    const mime = (res.headers.get('content-type') || 'image/png').split(';')[0].trim().toLowerCase();
    const pathname = new URL(url).pathname;
    const base = path.basename(pathname) || 'image' + (EXT_BY_MIME[mime] || '.png');
    return { buffer, mime, name: base };
  }
  throw Error('Unsupported image URL.');
}

module.exports = { resolveImageData, EXT_BY_MIME };
