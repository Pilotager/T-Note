import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { isInsideCode } from './cm-markdown-ui';

class Formula extends WidgetType {
  constructor(source) {
    super();
    this.source = source;
  }
  eq(other) {
    return other.source === this.source;
  }
  toDOM(view) {
    const span = document.createElement('span');
    span.textContent = this.source;
    import('katex')
      .then(({ default: k }) => {
        k.render(this.source, span, { throwOnError: false, trust: false });
        view.requestMeasure();
      })
      .catch(() => {});
    return span;
  }
  ignoreEvent() {
    return false;
  }
}

function compute(view) {
  const { state } = view,
    marks = [];
  const selected = (from, to) => state.selection.ranges.some((r) => r.to >= from && r.from <= to);
  const tree = syntaxTree(state);
  const hide = Decoration.replace({});
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(n) {
        const start = state.doc.lineAt(n.from),
          end = state.doc.lineAt(n.to);
        if (selected(start.from, end.to)) return;
        if (
          ['EmphasisMark', 'StrikethroughMark', 'HeaderMark', 'QuoteMark', 'LinkMark'].includes(n.name) ||
          (n.name === 'CodeMark' && n.node.parent?.name === 'InlineCode') ||
          (n.name === 'URL' && n.node.parent?.name === 'Link')
        ) {
          if (n.to > n.from && start.number === end.number) marks.push(hide.range(n.from, n.to));
        }
        if (n.name === 'Image') {
          if (start.number === end.number)
            marks.push(Decoration.mark({ class: 'live-image-source' }).range(n.from, n.to));
          return false;
        }
        if (n.name === 'Blockquote') marks.push(Decoration.line({ class: 'live-quote' }).range(start.from));
      },
    });
    for (let i = state.doc.lineAt(from).number; i <= state.doc.lineAt(to).number; i++) {
      const line = state.doc.line(i);
      if (selected(line.from, line.to) || !line.text.includes('$')) continue;
      for (const m of line.text.matchAll(/(?<![\\$])\$([^$\n]+?)\$(?!\$)/g)) {
        const pos = line.from + m.index;
        if (
          isInsideCode(state, pos) ||
          !['Paragraph', 'Document', 'Blockquote', 'ListItem'].includes(tree.resolveInner(pos, 1).name)
        )
          continue;
        marks.push(Decoration.replace({ widget: new Formula(m[1]) }).range(pos, pos + m[0].length));
      }
    }
  }
  return Decoration.set(marks, true);
}
export const liveMode = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = compute(view);
    }
    update(u) {
      if (
        u.selectionSet ||
        u.docChanged ||
        u.viewportChanged ||
        syntaxTree(u.state) !== syntaxTree(u.startState)
      )
        this.decorations = compute(u.view);
    }
  },
  { decorations: (p) => p.decorations },
);
