import { GutterMarker, gutter } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';

class NumberMarker extends GutterMarker {
  constructor(value, level) {
    super();
    this.value = value;
    this.elementClass = level ? 'live-heading-' + level : '';
  }
  eq(other) {
    return other.value === this.value && other.elementClass === this.elementClass;
  }
  toDOM() {
    return document.createTextNode(String(this.value));
  }
}

// Match the height of the first visual row even when a heading wraps.
export function editorNumbers(relative, live) {
  return gutter({
    class: 'cm-lineNumbers',
    lineMarker(view, line) {
      const { doc, selection } = view.state;
      const n = doc.lineAt(line.from).number;
      const cursor = doc.lineAt(selection.main.head).number;
      let level;
      if (live) {
        for (let node = syntaxTree(view.state).resolveInner(line.from, 1); node; node = node.parent) {
          if (!/^(ATX|Setext)Heading[1-6]$/.test(node.name) || doc.lineAt(node.from).number !== n) continue;
          if (!selection.ranges.some((r) => r.to >= line.from && r.from <= doc.lineAt(node.to).to))
            level = node.name.at(-1);
          break;
        }
      }
      return new NumberMarker(relative && n !== cursor ? Math.abs(n - cursor) : n, level);
    },
    lineMarkerChange: (u) =>
      u.selectionSet || u.docChanged || syntaxTree(u.state) !== syntaxTree(u.startState),
    initialSpacer: (view) => new NumberMarker(view.state.doc.lines),
    updateSpacer: (_, update) => new NumberMarker(update.state.doc.lines),
  });
}
