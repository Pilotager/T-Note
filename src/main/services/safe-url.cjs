'use strict';

const net = require('node:net');

function isPrivateIPv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIPv6(ip) {
  const clean = ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (clean === '::' || clean === '::1') return true;
  const mapped = clean.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return isPrivateIPv4(mapped[1]);
  const mappedHex = clean.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isPrivateIPv4(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
  }
  if (/^(?:fc|fd)/i.test(clean)) return true; // Unique local fc00::/7
  if (/^fe[89ab]/i.test(clean)) return true; // Link-local fe80::/10
  if (/^ff/i.test(clean)) return true; // Multicast
  return false;
}

function assertPublicHttpUrl(raw) {
  let url;
  try {
    url = new URL(String(raw || '').trim());
  } catch {
    throw Error('Invalid URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw Error('Only http and https URLs are supported.');
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw Error('Local and private network URLs are blocked.');
  }
  const ipType = net.isIP(host);
  if (ipType === 4 && isPrivateIPv4(host)) {
    throw Error('Local and private network URLs are blocked.');
  }
  if (ipType === 6 && isPrivateIPv6(host)) {
    throw Error('Local and private network URLs are blocked.');
  }
  return url;
}

async function fetchPublicUrl(rawUrl, options = {}, fetcher = fetch, maxRedirects = 5) {
  let current = assertPublicHttpUrl(rawUrl);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetcher(current.href, { ...options, redirect: 'manual' });
    const status = res?.status || 0;
    if (status >= 300 && status < 400) {
      const location = res.headers?.get?.('location');
      if (!location) return res;
      current = assertPublicHttpUrl(new URL(location, current).href);
      continue;
    }
    return res;
  }
  throw Error('Too many redirects.');
}

module.exports = { assertPublicHttpUrl, fetchPublicUrl };
