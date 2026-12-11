import { lineAnchor } from '../../lib/note-links';

// Preview text can span inline markup or multiple blocks. Its offsets are DOM
// offsets, so use the renderer's source maps to link to the enclosing Markdown.
export function previewSelectionReference(selection, body, target) {
  if (!body || !selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const root = range.commonAncestorContainer;
  if (!body.contains(root) || !body.contains(target) || !range.intersectsNode(target)) return null;

  const text = selection.toString();
  if (!text.trim()) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let first, last;
  for (let node = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) {
      if (first) break;
      continue;
    }
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : node.length;
    if (from >= to) continue;
    const block = node.parentElement?.closest('[data-source-line]');
    if (block) {
      first ??= block;
      last = block;
    }
  }
  if (!first) return { selection: text };
  let start = Number(first.dataset.sourceLine);
  let end = Number(last.dataset.sourceLineEnd || last.dataset.sourceLine);
  if (first === last && start < end) {
    const code = first.matches('.ed-fence') ? first.querySelector('pre > code') : null;
    const paragraph = first.matches('p') && first.textContent.split('\n').length === end - start + 1;
    const lines = code || (paragraph && first);
    if (lines && lines.contains(root)) {
      const before = range.cloneRange();
      before.selectNodeContents(lines);
      before.setEnd(range.startContainer, range.startOffset);
      start += (code ? 1 : 0) + before.toString().split('\n').length - 1;
      end = start + range.toString().replace(/\n$/, '').split('\n').length - 1;
    }
  }
  return { selection: text, anchor: lineAnchor(start, end) };
}
