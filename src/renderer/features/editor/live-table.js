import { Decoration, WidgetType } from '@codemirror/view';

// Spacers follow the delimiters on screen. They are never inserted into Markdown.
class CellSpace extends WidgetType {
  constructor(width) {
    super();
    this.width = width;
  }
  eq(other) {
    return this.width === other.width;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'live-cell-space';
    el.style.width = this.width;
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

function cells(line) {
  const bounds = [];
  for (const m of line.text.matchAll(/\\.|\|/g)) {
    if (m[0] === '|') bounds.push(m.index);
  }
  if (bounds[0] !== 0) bounds.unshift(-1);
  if (bounds.at(-1) !== line.length - 1) bounds.push(line.length);
  return bounds.slice(1).map((end, i) => {
    const text = line.text.slice(bounds[i] + 1, end);
    let wide = 0,
      latin = 0;
    for (const c of text)
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}！-～]/u.test(
        c,
      )
        ? wide++
        : latin++;
    return { at: line.from + end, wide, latin };
  });
}

export function alignTable(doc, first, last, marks) {
  const rows = [],
    widths = [];
  for (let n = first; n <= last; n++) {
    const row = cells(doc.line(n));
    rows.push(row);
    row.forEach(({ wide, latin }, i) => {
      // Han glyphs use one em, while Latin glyphs use the editor's monospace advance.
      const size = wide + latin * 0.602;
      if (!widths[i] || size > widths[i].size) widths[i] = { size, wide, latin };
    });
  }
  for (const row of rows)
    row.forEach(({ at, wide, latin }, i) => {
      const max = widths[i];
      if (max.latin === latin && max.wide === wide) return;
      const gap = 'calc(' + (max.wide - wide) + 'em + ' + (max.latin - latin) + 'ch)';
      marks.push(Decoration.widget({ widget: new CellSpace(gap), side: 1 }).range(at));
    });
}
