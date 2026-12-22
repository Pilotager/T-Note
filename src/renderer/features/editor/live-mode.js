import { Decoration, ViewPlugin, WidgetType } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { hostFacet } from './cm-extensions';
import { LiveFence } from './live-fence';
import { alignTable } from './live-table';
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
  const seen = new Set();
  const lineStyle = (at, name) => marks.push(Decoration.line({ class: name }).range(at));
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(n) {
        const start = state.doc.lineAt(n.from),
          end = state.doc.lineAt(n.to);
        if (n.name === 'FencedCode') {
          const info = start.text.match(/^ {0,3}(?:`{3,}|~{3,})(.*)$/);
          if (info && !selected(start.from, start.to) && !seen.has(n.from)) {
            seen.add(n.from);
            marks.push(
              Decoration.replace({ widget: new LiveFence(info[1], n.to - start.from) }).range(
                start.from,
                start.to,
              ),
            );
          }
          if (
            info &&
            end.number > start.number &&
            /^\s*(`{3,}|~{3,})\s*$/.test(end.text) &&
            !selected(end.from, end.to)
          ) {
            marks.push(hide.range(end.from, end.to));
          }
          return false;
        }
        if (n.name === 'CodeBlock') return false;
        if (n.name === 'Table') {
          alignTable(
            state.doc,
            Math.max(start.number, state.doc.lineAt(from).number),
            Math.min(end.number, state.doc.lineAt(to).number),
            marks,
          );
          return false;
        }
        if (n.name === 'Blockquote') {
          const alert = start.text
            .match(/^\s*>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i)?.[1]
            .toLowerCase();
          for (
            let i = Math.max(start.number, state.doc.lineAt(from).number);
            i <= Math.min(end.number, state.doc.lineAt(to).number);
            i++
          ) {
            const line = state.doc.line(i);
            if (!selected(line.from, line.to))
              lineStyle(line.from, 'live-quote' + (alert ? ' live-' + alert : ''));
          }
        }
        if (selected(start.from, end.to)) return;
        if (/^(?:ATX|Setext)Heading[1-6]$/.test(n.name)) {
          lineStyle(start.from, 'live-heading live-heading-' + n.name.at(-1));
        }
        if (n.name === 'Link' && start.number === end.number) {
          if (
            /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i.test(state.sliceDoc(n.from, n.to)) &&
            /^\s*>\s*$/.test(state.sliceDoc(start.from, n.from))
          ) {
            marks.push(hide.range(n.from, n.from + 2), hide.range(n.to - 1, n.to));
            marks.push(Decoration.mark({ class: 'live-alert-title' }).range(n.from + 2, n.to - 1));
            return false;
          }
          const url = n.node.getChild('URL');
          const labelEnd = n.node.getChildren('LinkMark')[1];
          if (!url || !labelEnd) return;
          const href = state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '');
          if (!/^(?:https?:\/\/|mailto:|#|t-note:\/\/note[/:])/i.test(href) || labelEnd.from <= n.from + 1)
            return;
          marks.push(hide.range(n.from, n.from + 1), hide.range(labelEnd.from, n.to));
          marks.push(
            Decoration.mark({
              class: 'live-link',
              attributes: { 'data-live-link': href, title: href },
            }).range(n.from + 1, labelEnd.from),
          );
          return false;
        }
        if (n.name === 'HeaderMark' || n.name === 'QuoteMark') {
          const space = state.sliceDoc(n.to, n.to + 1) === ' ' ? 1 : 0;
          marks.push(hide.range(n.from, n.to + space));
          return;
        }
        if (
          ['EmphasisMark', 'StrikethroughMark'].includes(n.name) ||
          (n.name === 'CodeMark' && n.node.parent?.name === 'InlineCode')
        ) {
          if (n.to > n.from && start.number === end.number) marks.push(hide.range(n.from, n.to));
        }
        if (n.name === 'Image') {
          const url = n.node.getChild('URL');
          const src = url && state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '');
          if (
            start.number === end.number &&
            state.facet(hostFacet)?.current?.prefs.inlineImageWidgets !== false &&
            /^(?:https?:|data:image|t-note-asset:)/i.test(src)
          )
            marks.push(Decoration.mark({ class: 'live-image-source' }).range(n.from, n.to));
          return false;
        }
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
  {
    decorations: (p) => p.decorations,
    eventHandlers: {
      mousedown(event, view) {
        const link = event.target.closest?.('[data-live-link]');
        if (!link || event.button || event.shiftKey || event.altKey || event.ctrlKey) return false;
        event.preventDefault();
        view.state.facet(hostFacet)?.current?.followLink(link.dataset.liveLink, link.textContent);
        return true;
      },
    },
  },
);
