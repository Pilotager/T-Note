'use strict';
const FENCE_ATTR = /((?<k1>[^=\s]+)=((?<v1>(["'`])(.*?)\5)|(?<v2>\S+)))|(?<k2>\S+)/g;
function parseFenceMeta(info = '') {
  const trimmed = String(info || '').trim();
  if (!trimmed) return { lang: '', meta: {} };
  const space = trimmed.search(/\s/);
  const lang = space === -1 ? trimmed : trimmed.slice(0, space);
  const rest = space === -1 ? '' : trimmed.slice(space + 1).trim();
  const meta = {};
  if (rest) {
    for (const match of rest.matchAll(FENCE_ATTR)) {
      const { k1, k2, v1, v2 } = match.groups || {};
      const key = k1 ?? k2;
      if (!key) continue;
      let val = v1 ?? v2;
      if (val === undefined) {
        meta[key] = 'true';
        continue;
      }
      if (val.length >= 2 && (val[0] === '"' || val[0] === "'" || val[0] === '`') && val[0] === val.at(-1)) {
        val = val.slice(1, -1);
      }
      meta[key] = val;
    }
  }
  return { lang, meta };
}

function fenceLine(meta) {
  const n = Number(String(meta.line || meta.start || meta.lineStart || '1').split('-')[0]);
  return Number.isSafeInteger(n) && n > 0 ? n : 1;
}
module.exports = { parseFenceMeta, fenceLine };
