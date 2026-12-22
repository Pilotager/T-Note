import { useLayoutEffect } from 'react';
import { StateEffect } from '@codemirror/state';
import { Decoration, ViewPlugin } from '@codemirror/view';

const showLines = StateEffect.define();
const highlight = Decoration.line({ class: 'agent-edited' });
const duration = 1800;

// Visual state belongs to the view, not to the document or undo history.
export const agentHighlights = ViewPlugin.fromClass(
  class {
    decorations = Decoration.none;
    update(update) {
      if (update.docChanged) this.decorations = Decoration.none;
      for (const transaction of update.transactions) {
        for (const effect of transaction.effects) {
          if (!effect.is(showLines)) continue;
          const doc = update.state.doc;
          this.decorations = Decoration.set(
            effect.value.filter((n) => n > 0 && n <= doc.lines).map((n) => highlight.range(doc.line(n).from)),
          );
        }
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

function previewBlocks(root, lines) {
  const blocks = new Set();
  for (const block of root.querySelectorAll('[data-source-line]')) {
    const start = Number(block.dataset.sourceLine);
    const end = Number(block.dataset.sourceLineEnd || start);
    if (!lines.some((line) => line >= start && line <= end)) continue;
    // A list or quote may have its own source range as well as mapped children.
    for (let parent = block.parentElement; parent && parent !== root; parent = parent.parentElement)
      blocks.delete(parent);
    blocks.add(block);
  }
  return blocks;
}

export function useAgentHighlight(event, viewRef, previewRef, html, previewReady, sessionKey) {
  useLayoutEffect(() => {
    const view = viewRef.current;
    const remaining = event && duration - (Date.now() - event.time);
    if (!view || view.composing || !remaining || remaining <= 0) return;
    view.dispatch({ effects: showLines.of(event.lines) });
    const clear = () => {
      if (view.plugin(agentHighlights)?.decorations.size) view.dispatch({ effects: showLines.of([]) });
    };
    const timer = setTimeout(clear, remaining);
    return () => {
      clearTimeout(timer);
      clear();
    };
  }, [event, sessionKey, viewRef]);
  useLayoutEffect(() => {
    const root = previewRef.current;
    const remaining = event && duration - (Date.now() - event.time);
    if (!root || !previewReady || !remaining || remaining <= 0) return;
    const blocks = previewBlocks(root, event.lines);
    for (const block of blocks) block.classList.add('agent-edited');
    const clear = () => {
      for (const block of blocks) block.classList.remove('agent-edited');
    };
    const timer = setTimeout(clear, remaining);
    return () => {
      clearTimeout(timer);
      clear();
    };
  }, [event, sessionKey, previewRef, previewReady, html]);
}
