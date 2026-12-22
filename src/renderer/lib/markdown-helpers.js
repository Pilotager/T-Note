export { parseFenceMeta } from '../../shared/fence-meta.cjs';
const SIZE_VALUE = String.raw`(?:\d*\.)?\d+(?:%|ch|cm|em|ex|in|mm|pc|pt|px)?|auto`;
const WIDTH_TOKEN = new RegExp(`^w(?:idth)?:(${SIZE_VALUE})$`, 'i');
const HEIGHT_TOKEN = new RegExp(`^h(?:eight)?:(${SIZE_VALUE})$`, 'i');

export function parseImageSize(alt = '') {
  let width;
  let height;
  for (const token of String(alt || '').split(/\s+/)) {
    const wm = token.match(WIDTH_TOKEN);
    if (wm) width = wm[1];
    const hm = token.match(HEIGHT_TOKEN);
    if (hm) height = hm[1];
  }
  return { width, height };
}

export function updateImageSizeInAlt(alt = '', { width, height } = {}) {
  const kept = String(alt || '')
    .split(/\s+/)
    .filter((token) => {
      if (!token) return false;
      if (width !== undefined && WIDTH_TOKEN.test(token)) return false;
      if (height !== undefined && HEIGHT_TOKEN.test(token)) return false;
      return true;
    });
  if (width && width !== 'auto') kept.push('w:' + width);
  if (height && height !== 'auto') kept.push('h:' + height);
  return kept.join(' ');
}

export function cssImageDimension(value) {
  if (!value || value === 'auto') return '';
  if (/^\d+(?:\.\d+)?$/.test(value)) return value + 'px';
  return value;
}

export function countMarkdownTasks(body = '') {
  let total = 0;
  let checked = 0;
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  for (const line of String(body || '').split('\n')) {
    const fence = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      const ch = fence[1][0];
      const len = fence[1].length;
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
        fenceLen = len;
      } else if (ch === fenceChar && len >= fenceLen && /^\s*(`{3,}|~{3,})\s*$/.test(line)) {
        inFence = false;
      }
      continue;
    }
    if (inFence) continue;
    const m = line.match(/^\s*(?:[-+*]|\d+[.)])\s+\[([ xX])\]\s+/);
    if (m) {
      total++;
      if (m[1] !== ' ') checked++;
    }
  }
  return { total, checked };
}

export function noteTaskCounts(note) {
  if (!note) return { total: 0, checked: 0 };
  if (typeof note.body === 'string') return countMarkdownTasks(note.body);
  if (Number.isFinite(note.numOfTasks)) {
    return {
      total: Math.max(0, note.numOfTasks),
      checked: Math.max(0, Math.min(note.numOfTasks, note.numOfCheckedTasks || 0)),
    };
  }
  return { total: 0, checked: 0 };
}

export function thumbnailUrl(src, width) {
  if (!/^t-note-asset:\/\/file\/[a-f0-9]{64}$/i.test(src)) return src;
  const size = /^\d+(px)?$/.test(width) ? Number.parseInt(width, 10) : 800;
  return src + '?thumb=' + (size <= 240 ? 480 : size <= 480 ? 960 : 1600);
}
export function imageAlignment(alt) {
  return /(?:^|\s)align:(left|center|right)(?:\s|$)/.exec(alt)?.[1] || '';
}
