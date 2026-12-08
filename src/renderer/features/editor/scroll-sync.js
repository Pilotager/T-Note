const IGNORED_TAGS = new Set(['STRONG', 'EM', 'I', 'BR', 'SPAN', 'CODE', 'A']);

function lineValue(el, end = false) {
  if (!el?.dataset) return -1;
  const raw = end ? el.dataset.sourceLineEnd || el.dataset.sourceLine : el.dataset.sourceLine;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 1 ? num : -1;
}

function collectPreviewBlocks(container) {
  const scope = container?.querySelector('.ed-preview-body') || container;
  if (!scope) return [];
  const blocks = [];
  for (const el of scope.querySelectorAll('[data-source-line]')) {
    if (IGNORED_TAGS.has(el.tagName)) continue;
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) continue;
    const start = lineValue(el, false);
    if (start < 1) continue;
    blocks.push({ el, start, end: lineValue(el, true) });
  }
  blocks.sort((a, b) => a.start - b.start);
  return blocks;
}

export function interpolateScroll(anchors, line) {
  if (!anchors.length || !Number.isFinite(line)) return null;
  if (line <= anchors[0].line) {
    if (line <= 1) return 0;
    const ratio = (line - 1) / Math.max(1, anchors[0].line - 1);
    return Math.max(0, ratio * anchors[0].top);
  }
  for (let i = 0; i < anchors.length; i++) {
    const curr = anchors[i];
    if (curr.line === line) return curr.top;
    if (curr.line > line) {
      const prev = anchors[i - 1];
      const span = curr.line - prev.line;
      const t = span > 0 ? (line - prev.line) / span : 0;
      return prev.top + t * (curr.top - prev.top);
    }
  }
  const last = anchors[anchors.length - 1];
  const prev = anchors.length > 1 ? anchors[anchors.length - 2] : { line: 1, top: 0 };
  const extraSpan = Math.max(1, (last.end || last.line) - prev.line);
  const ratio = (line - last.line) / extraSpan;
  return last.top + Math.max(0, ratio) * Math.max(0, last.bottom - last.top);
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
  if (container.scrollTop <= 0) return 1;
  const blocks = collectPreviewBlocks(container);
  if (!blocks.length) return null;
  const containerRect = container.getBoundingClientRect();
  let prevLine = 1;
  let prevOffset = -container.scrollTop;
  let nextLine = 0;
  let nextOffset = 0;
  for (const b of blocks) {
    const offset = b.el.getBoundingClientRect().top - containerRect.top;
    if (offset < 0) {
      prevLine = b.start;
      prevOffset = offset;
    } else {
      nextLine = b.start;
      nextOffset = offset;
      break;
    }
  }
  if (nextLine < prevLine) {
    const last = blocks[blocks.length - 1];
    nextOffset = last.el.getBoundingClientRect().bottom - containerRect.top;
    nextLine = last.end + 1;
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
  const blocks = collectPreviewBlocks(container);
  if (!blocks.length) return;
  const baseTop = container.getBoundingClientRect().top - container.scrollTop;
  const deduped = [];
  for (const b of blocks) {
    const rect = b.el.getBoundingClientRect();
    const top = rect.top - baseTop;
    const bottom = rect.bottom - baseTop;
    const last = deduped[deduped.length - 1];
    if (last && last.line === b.start) {
      last.bottom = Math.max(last.bottom, bottom);
      last.end = Math.max(last.end, b.end);
    } else {
      deduped.push({ line: b.start, end: b.end, top, bottom });
    }
  }
  const target = interpolateScroll(deduped, fractionalLine);
  if (typeof target === 'number' && Number.isFinite(target)) {
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    container.scrollTop = Math.max(0, Math.min(maxScroll, target));
  }
}
