const IGNORED_TAGS = new Set(['STRONG', 'EM', 'I', 'BR', 'SPAN', 'CODE', 'A']);
const anchorCache = new WeakMap();

function lineValue(el, end = false) {
  if (!el?.dataset) return -1;
  const raw = end ? el.dataset.sourceLineEnd || el.dataset.sourceLine : el.dataset.sourceLine;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 1 ? num : -1;
}

export function invalidatePreviewAnchors(container) {
  if (container) anchorCache.delete(container);
}

function getPreviewAnchors(container) {
  if (!container) return [];
  const scrollHeight = container.scrollHeight;
  const clientWidth = container.clientWidth;
  const cached = anchorCache.get(container);
  if (cached && cached.scrollHeight === scrollHeight && cached.clientWidth === clientWidth) {
    return cached.anchors;
  }
  const scope = container.querySelector('.ed-preview-body') || container;
  if (!scope) return [];
  const baseTop = container.getBoundingClientRect().top - container.scrollTop;
  const blocks = [];
  for (const el of scope.querySelectorAll('[data-source-line]')) {
    if (IGNORED_TAGS.has(el.tagName)) continue;
    const start = lineValue(el, false);
    if (start < 1) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    blocks.push({
      line: start,
      end: lineValue(el, true),
      top: rect.top - baseTop,
      bottom: rect.bottom - baseTop,
    });
  }
  blocks.sort((a, b) => a.line - b.line);
  const anchors = [];
  for (const b of blocks) {
    const last = anchors[anchors.length - 1];
    if (last && last.line === b.line) {
      last.bottom = Math.max(last.bottom, b.bottom);
      last.end = Math.max(last.end, b.end);
    } else {
      anchors.push(b);
    }
  }
  anchorCache.set(container, { anchors, scrollHeight, clientWidth });
  return anchors;
}

export function interpolateScroll(anchors, line) {
  if (!anchors.length || !Number.isFinite(line)) return null;
  if (line <= anchors[0].line) {
    if (line <= 1) return 0;
    const ratio = (line - 1) / Math.max(1, anchors[0].line - 1);
    return Math.max(0, ratio * anchors[0].top);
  }
  const lastIdx = anchors.length - 1;
  if (line >= anchors[lastIdx].line) {
    const last = anchors[lastIdx];
    if (line === last.line) return last.top;
    const prev = anchors.length > 1 ? anchors[lastIdx - 1] : { line: 1, top: 0 };
    const extraSpan = Math.max(1, (last.end || last.line) - prev.line);
    const ratio = (line - last.line) / extraSpan;
    return last.top + Math.max(0, ratio) * Math.max(0, last.bottom - last.top);
  }
  let lo = 0;
  let hi = lastIdx;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (anchors[mid].line < line) lo = mid + 1;
    else hi = mid;
  }
  const curr = anchors[lo];
  if (curr.line === line) return curr.top;
  const prev = anchors[lo - 1];
  const span = curr.line - prev.line;
  const t = span > 0 ? (line - prev.line) / span : 0;
  return prev.top + t * (curr.top - prev.top);
}

export function getEditorTopLine(view) {
  if (!view) return null;
  const scrollTop = view.scrollDOM.scrollTop;
  if (scrollTop <= 0) return 1;
  const block = view.lineBlockAtHeight(scrollTop);
  const line = view.state.doc.lineAt(block.from);
  const frac = block.height > 0 ? Math.max(0, Math.min(1, (scrollTop - block.top) / block.height)) : 0;
  return line.number + frac;
}

export function scrollEditorToLine(view, fractionalLine) {
  if (!view || !Number.isFinite(fractionalLine)) return;
  const totalLines = view.state.doc.lines;
  const clamped = Math.max(1, Math.min(totalLines + 0.99, fractionalLine));
  const lineNum = Math.min(totalLines, Math.max(1, Math.floor(clamped)));
  const frac = Math.max(0, clamped - lineNum);
  const block = view.lineBlockAt(view.state.doc.line(lineNum).from);
  view.scrollDOM.scrollTop = Math.max(0, block.top + frac * block.height);
}

export function getPreviewTopLine(container) {
  if (!container) return null;
  const scrollTop = container.scrollTop;
  if (scrollTop <= 0) return 1;
  const anchors = getPreviewAnchors(container);
  if (!anchors.length) return null;
  let lo = 0;
  let hi = anchors.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (anchors[mid].top < scrollTop) lo = mid + 1;
    else hi = mid;
  }
  const prev = lo > 0 ? anchors[lo - 1] : null;
  const next = lo < anchors.length ? anchors[lo] : null;
  const prevLine = prev ? prev.line : 1;
  const prevOffset = prev ? prev.top - scrollTop : -scrollTop;
  let nextLine;
  let nextOffset;
  if (next) {
    nextLine = next.line;
    nextOffset = next.top - scrollTop;
  } else {
    const last = anchors[anchors.length - 1];
    nextLine = last.end + 1;
    nextOffset = last.bottom - scrollTop;
  }
  const denom = nextOffset - prevOffset;
  const progress = denom > 0 ? Math.max(0, Math.min(1, -prevOffset / denom)) : 0;
  return prevLine + progress * Math.max(0, nextLine - prevLine);
}

export function scrollPreviewToLine(container, fractionalLine) {
  if (!container || !Number.isFinite(fractionalLine)) return;
  if (fractionalLine <= 1.01) {
    container.scrollTop = 0;
    return;
  }
  const anchors = getPreviewAnchors(container);
  if (!anchors.length) return;
  const target = interpolateScroll(anchors, fractionalLine);
  if (typeof target === 'number' && Number.isFinite(target)) {
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    container.scrollTop = Math.max(0, Math.min(maxScroll, target));
  }
}
