export function collectPreviewHighlights(root, query, regexp, caseSensitive) {
  if (!root || !window.Highlight || !CSS.highlights) return [];
  CSS.highlights.delete('t-note-found');
  CSS.highlights.delete('t-note-selected');
  if (!query) return [];
  let pattern;
  try {
    pattern = new RegExp(regexp ? query : RegExp.escape(query), caseSensitive ? 'gu' : 'giu');
  } catch {
    return [];
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const groups = new Map();
  const ranges = [];
  let node;
  while ((node = walker.nextNode())) {
    if (node.parentElement?.closest('button,svg,.katex-mathml,.ed-preview-metadata')) continue;
    const block = node.parentElement?.closest('p,pre,li,td,th,h1,h2,h3,h4,h5,h6,blockquote') || root;
    if (!groups.has(block)) groups.set(block, []);
    groups.get(block).push(node);
  }
  for (const nodes of groups.values()) {
    const text = nodes.map((n) => n.data).join('');
    let start = 0;
    let offset = 0;
    for (const match of text.matchAll(pattern)) {
      if (!match[0].length) continue;
      while (start < nodes.length - 1 && offset + nodes[start].length <= match.index)
        offset += nodes[start++].length;
      let end = start;
      let endOffset = offset;
      const last = match.index + match[0].length;
      while (end < nodes.length - 1 && endOffset + nodes[end].length < last) endOffset += nodes[end++].length;
      const range = new Range();
      range.setStart(nodes[start], match.index - offset);
      range.setEnd(nodes[end], last - endOffset);
      ranges.push(range);
      if (ranges.length === 3000) break;
    }
    if (ranges.length === 3000) break;
  }
  if (ranges.length) CSS.highlights.set('t-note-found', new Highlight(...ranges));
  return ranges;
}

export function selectPreviewHighlight(ranges, index) {
  if (!window.Highlight || !CSS.highlights) return null;
  CSS.highlights.delete('t-note-selected');
  if (!ranges || !ranges.length) return null;
  const current = ranges[((index % ranges.length) + ranges.length) % ranges.length];
  if (current) CSS.highlights.set('t-note-selected', new Highlight(current));
  return current;
}

export function setPreviewHighlights(root, query, index, regexp, caseSensitive) {
  const ranges = collectPreviewHighlights(root, query, regexp, caseSensitive);
  const current = selectPreviewHighlight(ranges, index);
  return { ranges, current };
}
