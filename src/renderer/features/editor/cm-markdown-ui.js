import emojis from 'markdown-it-emoji/lib/data/full.mjs';
import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';

export function isInsideCode(state, pos) {
  const node = syntaxTree(state).resolveInner(pos, -1);
  for (let cur = node; cur; cur = cur.parent) {
    if (['FencedCode', 'CodeBlock', 'InlineCode', 'CodeText'].includes(cur.type.name)) return true;
  }
  return false;
}

const tableBegin = Decoration.line({ class: 'md-table-begin' });
const tableBody = Decoration.line({ class: 'md-table' });
const tableEnd = Decoration.line({ class: 'md-table-end' });

function buildTableDecorations(view) {
  const entries = [];
  const doc = view.state.doc;
  const tree = syntaxTree(view.state);
  const seen = new Set();

  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(node) {
        if (node.type.name !== 'Table') return;
        if (seen.has(node.from)) return false;
        seen.add(node.from);
        const startLine = doc.lineAt(node.from);
        const endLine = doc.lineAt(Math.max(node.from, node.to - 1));
        const visStart = doc.lineAt(Math.max(node.from, from));
        const visEnd = doc.lineAt(Math.min(Math.max(node.from, node.to - 1), to));
        for (let n = visStart.number; n <= visEnd.number; n++) {
          const l = doc.line(n);
          entries.push({ from: l.from, deco: tableBody, order: 0 });
          if (n === startLine.number) entries.push({ from: l.from, deco: tableBegin, order: 1 });
          if (n === endLine.number) entries.push({ from: l.from, deco: tableEnd, order: 1 });
        }
        return false;
      },
    });
  }

  entries.sort((a, b) => a.from - b.from || a.order - b.order);
  const builder = new RangeSetBuilder();
  for (const e of entries) builder.add(e.from, e.from, e.deco);
  return builder.finish();
}

export const tableCardDecorationsPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = buildTableDecorations(view);
    }
    update(update) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = buildTableDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

const inlineCodeDeco = Decoration.mark({ class: 'md-inline-code' });
const listMarkDecos = [
  Decoration.mark({ class: 'md-list-mark md-list-mark-1' }),
  Decoration.mark({ class: 'md-list-mark md-list-mark-2' }),
  Decoration.mark({ class: 'md-list-mark md-list-mark-3' }),
];

function listDepth(node) {
  let depth = 0;
  for (let cur = node.parent; cur; cur = cur.parent) {
    if (cur.name === 'BulletList' || cur.name === 'OrderedList') depth++;
  }
  return Math.max(1, depth);
}

function buildMarkdownSyntaxDecorations(view) {
  const entries = [];
  const tree = syntaxTree(view.state);

  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(node) {
        if (node.name === 'InlineCode' && node.to > node.from) {
          entries.push({ from: node.from, to: node.to, deco: inlineCodeDeco });
          return false;
        }
        if (node.name === 'ListMark' && node.to > node.from) {
          const depth = listDepth(node.node);
          const deco = listMarkDecos[(depth - 1) % listMarkDecos.length];
          entries.push({ from: node.from, to: node.to, deco });
        }
      },
    });
  }

  entries.sort((a, b) => a.from - b.from || a.to - b.to);
  const builder = new RangeSetBuilder();
  for (const e of entries) builder.add(e.from, e.to, e.deco);
  return builder.finish();
}

export const markdownSyntaxDecorationsPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = buildMarkdownSyntaxDecorations(view);
    }
    update(update) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = buildMarkdownSyntaxDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

const taskMarkerDeco = Decoration.mark({ class: 'md-task-marker' });
const taskDoneDeco = Decoration.mark({ class: 'md-task-done-text' });
const TASK_LINE_RE = /^(\s*(?:[-+*]|\d+[.)])\s+)(\[([ xX])\])(\s+.*)?$/;

function buildTaskDecorations(view) {
  const entries = [];
  const doc = view.state.doc;

  for (const { from, to } of view.visibleRanges) {
    const startLine = doc.lineAt(from).number;
    const endLine = doc.lineAt(to).number;
    for (let n = startLine; n <= endLine; n++) {
      const line = doc.line(n);
      if (!line.text.includes('[')) continue;
      if (isInsideCode(view.state, line.from)) continue;
      const m = TASK_LINE_RE.exec(line.text);
      if (!m) continue;
      const markFrom = line.from + m[1].length;
      const markTo = markFrom + m[2].length;
      entries.push({ from: markFrom, to: markTo, deco: taskMarkerDeco });
      if (m[3] !== ' ' && m[4] && m[4].trim()) {
        const textFrom = markTo + 1;
        if (textFrom < line.to) {
          entries.push({ from: textFrom, to: line.to, deco: taskDoneDeco });
        }
      }
    }
  }

  entries.sort((a, b) => a.from - b.from || a.to - b.to);
  const builder = new RangeSetBuilder();
  for (const e of entries) builder.add(e.from, e.to, e.deco);
  return builder.finish();
}

export const taskMarkerExtension = [
  ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.decorations = buildTaskDecorations(view);
      }
      update(update) {
        if (
          update.docChanged ||
          update.viewportChanged ||
          syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
          this.decorations = buildTaskDecorations(update.view);
        }
      }
    },
    { decorations: (v) => v.decorations },
  ),
  EditorView.domEventHandlers({
    mousedown(e, view) {
      if (view.state.readOnly || e.button !== 0 || e.metaKey || e.ctrlKey) return false;
      const target = e.target instanceof Element ? e.target.closest('.md-task-marker') : null;
      if (!target) return false;
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
      if (pos == null) return false;
      const line = view.state.doc.lineAt(pos);
      const m = TASK_LINE_RE.exec(line.text);
      if (!m) return false;
      const boxFrom = line.from + m[1].length + 1;
      const nextChar = m[3] === ' ' ? 'x' : ' ';
      e.preventDefault();
      view.dispatch({
        changes: { from: boxFrom, to: boxFrom + 1, insert: nextChar },
        userEvent: 'input.task-toggle',
      });
      return true;
    },
  }),
];

const unwrapLineDeco = Decoration.line({ class: 'cm-unwrap-line' });

function buildUnwrapDecorations(view) {
  const doc = view.state.doc;
  const head = view.state.selection.main.head;
  const line = doc.lineAt(head);
  const tree = syntaxTree(view.state);
  let startNum = line.number;
  let endNum = line.number;
  for (let cur = tree.resolveInner(head, -1); cur; cur = cur.parent) {
    if (cur.type.name === 'Table') {
      startNum = doc.lineAt(cur.from).number;
      endNum = doc.lineAt(Math.max(cur.from, cur.to - 1)).number;
      break;
    }
  }
  const builder = new RangeSetBuilder();
  for (let n = startNum; n <= endNum; n++) {
    const l = doc.line(n);
    builder.add(l.from, l.from, unwrapLineDeco);
  }
  return builder.finish();
}

export const unwrapAtCursorPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = buildUnwrapDecorations(view);
    }
    update(update) {
      if (
        update.selectionSet ||
        update.docChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = buildUnwrapDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

const ALERT_OPTIONS = [
  { label: '> [!NOTE]', detail: '🔵 Note Alert', type: 'keyword' },
  { label: '> [!TIP]', detail: '🟢 Tip Alert', type: 'keyword' },
  { label: '> [!IMPORTANT]', detail: '🟣 Important Alert', type: 'keyword' },
  { label: '> [!WARNING]', detail: '🟠 Warning Alert', type: 'keyword' },
  { label: '> [!CAUTION]', detail: '🔴 Caution Alert', type: 'keyword' },
];

export function alertCompletion(context) {
  const match = context.matchBefore(/^>\s*\[![^\]]*$/);
  if (!match) return null;
  if (isInsideCode(context.state, context.pos)) return null;
  const line = context.state.doc.lineAt(context.pos);
  return {
    from: match.from,
    to: line.to,
    validFor: /^>\s*\[![^\]]*$/,
    options: ALERT_OPTIONS.map((opt) => ({
      ...opt,
      apply: (view, _c, from, to) => {
        const insert = opt.label + '\n> ';
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: from + insert.length },
        });
      },
    })),
  };
}

let cachedEmojiOptions = null;

function getEmojiOptions() {
  if (cachedEmojiOptions) return cachedEmojiOptions;
  cachedEmojiOptions = Object.entries(emojis).map(([name, glyph]) => ({
    label: ':' + name + ':',
    detail: glyph,
    type: 'text',
    apply: glyph,
  }));
  return cachedEmojiOptions;
}

export function emojiCompletion(context) {
  const match = context.matchBefore(/(?:^|\s):[a-z0-9_+-]{2,}$/i);
  if (!match) return null;
  if (isInsideCode(context.state, context.pos)) return null;
  const colonIdx = match.text.lastIndexOf(':');
  const from = match.from + colonIdx;
  const needle = match.text.slice(colonIdx + 1).toLowerCase();
  const options = getEmojiOptions()
    .filter((o) => o.label.includes(needle))
    .slice(0, 40);
  if (!options.length) return null;
  return {
    from,
    to: context.pos,
    filter: false,
    validFor: /^:[a-z0-9_+-]{2,}$/i,
    options,
  };
}
