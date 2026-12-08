'use strict';

const MAX_BYTES = 128 * 1024;

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/gi, (m, name) => {
      const map = {
        amp: '&',
        lt: '<',
        gt: '>',
        quot: '"',
        apos: "'",
        '#39': "'",
        nbsp: ' ',
      };
      return map[name.toLowerCase()] ?? m;
    });
}

function extractTitleFromHtml(html) {
  const source = String(html || '');
  const titleMatch = source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch?.[1]) {
    const clean = decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim();
    if (clean) return clean;
  }
  const metaMatch =
    source.match(/<meta\b[^>]*\b(?:property|name)=["'](?:og:title|twitter:title)["'][^>]*\bcontent=["']([^"']+)["'][^>]*>/i) ||
    source.match(/<meta\b[^>]*\bcontent=["']([^"']+)["'][^>]*\b(?:property|name)=["'](?:og:title|twitter:title)["'][^>]*>/i);
  if (metaMatch?.[1]) {
    const clean = decodeHtmlEntities(metaMatch[1]).replace(/\s+/g, ' ').trim();
    if (clean) return clean;
  }
  return '';
}

async function fetchPageTitle({ payload, fetcher = fetch }) {
  let url;
  try {
    url = new URL(String(payload?.url || ''));
  } catch {
    throw Error('Invalid URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw Error('Only http and https URLs are supported.');
  }
  const response = await fetcher(url.href, {
    headers: {
      accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
      'user-agent': 'T-Note',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw Error('HTTP ' + response.status);
  const type = String(response.headers?.get?.('content-type') || '');
  if (type && !/html|xml|text/i.test(type)) return { title: '' };

  let html = '';
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let received = 0;
    try {
      while (received < MAX_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        html += decoder.decode(value, { stream: true });
        if (/<\/(?:title|head)>/i.test(html)) break;
      }
      html += decoder.decode();
    } finally {
      reader.cancel().catch(() => {});
    }
  } else {
    html = String(await response.text()).slice(0, MAX_BYTES);
  }
  return { title: extractTitleFromHtml(html) };
}

module.exports = { fetchPageTitle, extractTitleFromHtml, decodeHtmlEntities };
