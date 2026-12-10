import { RangeSetBuilder, StateEffect } from '@codemirror/state';
import { Decoration, ViewPlugin, WidgetType } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { tr } from '../../lib/locale';
import {
  extractInnerCode,
  getCodeLanguageCatalog,
  hasClosingFence,
} from './cm-codeblock-helpers';

const FENCE_MARK = '```';

function isInsideBlockquote(node) {
  for (let cur = node.parent; cur; cur = cur.parent) {
    if (cur.name === 'Blockquote' || cur.name.startsWith('Alert')) return true;
  }
  return false;
}

function enclosingCodeblock(state, pos) {
  const tree = syntaxTree(state);
  for (const bias of [-1, 1]) {
    const node = tree.resolveInner(pos, bias);
    for (let cur = node; cur; cur = cur.parent) {
      if (cur.type.name === 'FencedCode' || cur.type.name === 'CodeBlock') {
        if (isInsideBlockquote(cur)) return null;
        return {
          from: cur.from,
          to: cur.to,
        };
      }
    }
  }
  return null;
}

function makeFenceOption(label, detail, needsClose) {
  return {
    label,
    detail,
    type: 'class',
    apply: needsClose
      ? (view, _completion, from, to) => {
          view.dispatch({
            changes: { from, to, insert: `${label}\n\n${FENCE_MARK}` },
            selection: { anchor: from + label.length + 1 },
          });
        }
      : label,
  };
}

export function codeFenceCompletion(context) {
  const match = context.matchBefore(/^```[^\n]*/);
  if (!match) return null;
  const line = context.state.doc.lineAt(context.pos);
  if (match.from !== line.from) return null;

  const block = enclosingCodeblock(context.state, context.pos);
  if (block && block.from !== line.from) return null;

  const needsClose = !hasClosingFence(context.state.doc, line.to);
  const catalog = getCodeLanguageCatalog();
  const options = [
    makeFenceOption(FENCE_MARK, tr('Plain text'), needsClose),
    ...catalog.map(({ token, display }) => makeFenceOption(FENCE_MARK + token, display, needsClose)),
  ];
  return {
    from: match.from,
    to: line.to,
    validFor: /^```[^\n]*$/,
    options,
  };
}

const lineBegin = Decoration.line({ class: 'md-codeblock-begin' });
const lineBody = Decoration.line({
  class: 'md-codeblock',
  attributes: { spellcheck: 'false', autocorrect: 'false' },
});
const lineEnd = Decoration.line({ class: 'md-codeblock-end' });
const fenceMarkDeco = Decoration.mark({ class: 'md-codeblock-fence-mark' });
const fenceInfoDeco = Decoration.mark({ class: 'md-codeblock-info' });

function buildCodeblockDecorations(view) {
  const entries = [];
  const doc = view.state.doc;
  const tree = syntaxTree(view.state);
  const seenBlocks = new Set();

  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(node) {
        if (node.type.name === 'FencedCode' || node.type.name === 'CodeBlock') {
          if (seenBlocks.has(node.from) || isInsideBlockquote(node.node)) return false;
          seenBlocks.add(node.from);

          const startLine = doc.lineAt(node.from);
          const endLine = doc.lineAt(Math.max(node.from, node.to - 1));
          const visStart = doc.lineAt(Math.max(node.from, from));
          const visEnd = doc.lineAt(Math.min(Math.max(node.from, node.to - 1), to));

          for (let n = visStart.number; n <= visEnd.number; n++) {
            const l = doc.line(n);
            entries.push({ from: l.from, to: l.from, deco: lineBody, order: 0 });
            if (n === startLine.number) {
              entries.push({ from: l.from, to: l.from, deco: lineBegin, order: 1 });
              const m = l.text.match(/^(\s*)(`{3,}|~{3,})([^\n]*)$/);
              if (m) {
                const fenceStart = l.from + m[1].length;
                const fenceEnd = fenceStart + m[2].length;
                entries.push({ from: fenceStart, to: fenceEnd, deco: fenceMarkDeco, order: 2 });
                if (m[3].length > 0) {
                  entries.push({ from: fenceEnd, to: l.to, deco: fenceInfoDeco, order: 3 });
                }
              }
            }
            if (n === endLine.number) {
              entries.push({ from: l.from, to: l.from, deco: lineEnd, order: 1 });
              if (n !== startLine.number) {
                const m = l.text.match(/^(\s*)(`{3,}|~{3,})\s*$/);
                if (m) {
                  const fenceStart = l.from + m[1].length;
                  const fenceEnd = fenceStart + m[2].length;
                  entries.push({ from: fenceStart, to: fenceEnd, deco: fenceMarkDeco, order: 2 });
                }
              }
            }
          }
          return false;
        }
      },
    });
  }

  entries.sort((a, b) => a.from - b.from || a.order - b.order || a.to - b.to);
  const builder = new RangeSetBuilder();
  for (const e of entries) {
    builder.add(e.from, e.to, e.deco);
  }
  return builder.finish();
}

export const codeblockDecorationsPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = buildCodeblockDecorations(view);
    }
    update(update) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = buildCodeblockDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

const COPY_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 8.5V5a1.5 1.5 0 0 0-1.5-1.5H15"/><path d="M6.5 3.5H4A1.5 1.5 0 0 0 2.5 5v15A1.5 1.5 0 0 0 4 21.5h5.5"/><path d="M14.5 4.8a.75.75 0 0 1-.71.5H7.71a.75.75 0 0 1-.71-.5l-.8-2.4a.75.75 0 0 1 .71-1h7.68a.75.75 0 0 1 .71 1Z"/><rect x="11.5" y="11" width="10" height="10.5" rx="1.5"/><path d="M14.2 14.3h4.6M14.2 17.2h4.6M14.2 20h2.2"/></svg>';

const CHECK_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

export const codeblockCopyButtonPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.view = view;
      this.currentBlock = null;
      this.pendingPosition = null;
      this.resetTimer = null;
      this.lastScrollLeft = 0;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'md-codeblock-copy-button';
      btn.title = tr('Copy code block');
      btn.setAttribute('aria-label', tr('Copy code block'));
      btn.innerHTML = COPY_SVG;
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', () => this.handleCopy());
      this.button = btn;
      this.view.scrollDOM.appendChild(btn);

      this.measureReq = {
        key: this,
        read: () => this.readMeasure(),
        write: () => this.writeMeasure(),
      };
      this.syncVisibility();
    }

    syncVisibility(forceMeasure = false) {
      const head = this.view.state.selection.main.head;
      const block = enclosingCodeblock(this.view.state, head);
      if (block) {
        const prev = this.currentBlock;
        const startLineNum = this.view.state.doc.lineAt(block.from).number;
        const changed = !prev || prev.from !== block.from || this.lastStartLine !== startLineNum;
        this.currentBlock = block;
        this.lastStartLine = startLineNum;
        this.button?.classList.add('visible');
        if (changed || forceMeasure) this.requestMeasure();
      } else if (this.currentBlock) {
        this.currentBlock = null;
        this.lastStartLine = null;
        this.hide();
      }
    }

    requestMeasure() {
      this.view.requestMeasure(this.measureReq);
    }

    readMeasure() {
      if (!this.button || !this.currentBlock) return;
      const startLine = this.view.state.doc.lineAt(this.currentBlock.from);
      const coords = this.view.coordsAtPos(startLine.from);
      const scrollDOM = this.view.scrollDOM;
      const scrollRect = scrollDOM.getBoundingClientRect();
      const lineTop = coords
        ? coords.top
        : this.view.documentTop + this.view.lineBlockAt(startLine.from).top;
      let lineEl = this.view.contentDOM;
      try {
        const domAt = this.view.domAtPos(startLine.from);
        const found = (domAt.node instanceof HTMLElement ? domAt.node : domAt.node.parentElement)?.closest(
          '.cm-line',
        );
        if (found && this.view.contentDOM.contains(found)) lineEl = found;
      } catch {}
      const blockRect = lineEl.getBoundingClientRect();
      const originLeft = scrollRect.left - scrollDOM.scrollLeft;
      const originTop = scrollRect.top - scrollDOM.scrollTop;
      const blockRight = blockRect.right - originLeft;
      const visibleRight = scrollDOM.scrollLeft + scrollDOM.clientWidth;
      const right = Math.max(12, scrollDOM.clientWidth - Math.min(blockRight, visibleRight) + 12);
      const top = Math.max(4, lineTop - originTop);
      this.pendingPosition = { top, right };
      this.lastScrollLeft = scrollDOM.scrollLeft;
    }

    writeMeasure() {
      if (!this.button || !this.pendingPosition) return;
      const { top, right } = this.pendingPosition;
      this.pendingPosition = null;
      this.button.style.top = top + 'px';
      this.button.style.right = right + 'px';
      this.button.classList.add('visible');
    }

    hide() {
      this.button?.classList.remove('visible');
    }

    async handleCopy() {
      if (!this.currentBlock) return;
      const raw = this.view.state.doc.sliceString(this.currentBlock.from, this.currentBlock.to);
      const code = extractInnerCode(raw);
      try {
        await navigator.clipboard.writeText(code);
        this.button.innerHTML = CHECK_SVG;
        this.button.classList.add('copied');
        clearTimeout(this.resetTimer);
        this.resetTimer = setTimeout(() => {
          if (this.button) {
            this.button.innerHTML = COPY_SVG;
            this.button.classList.remove('copied');
          }
        }, 1000);
      } catch {}
    }

    update(update) {
      if (
        update.selectionSet ||
        update.docChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.syncVisibility(update.geometryChanged || update.viewportChanged);
      } else if ((update.geometryChanged || update.viewportChanged) && this.currentBlock) {
        this.requestMeasure();
      }
    }

    destroy() {
      clearTimeout(this.resetTimer);
      this.button?.remove();
    }
  },
  {
    eventObservers: {
      scroll() {
        if (this.currentBlock && this.view.scrollDOM.scrollLeft !== this.lastScrollLeft) {
          this.requestMeasure();
        }
      },
    },
  },
);

const showSlashHintEffect = StateEffect.define();

class SlashHintWidget extends WidgetType {
  constructor(text) {
    super();
    this.text = text;
  }
  eq(other) {
    return other.text === this.text;
  }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-slash-placeholder';
    span.textContent = this.text;
    span.setAttribute('aria-hidden', 'true');
    return span;
  }
  ignoreEvent() {
    return true;
  }
}

export const slashLinePlaceholderPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.view = view;
      this.visible = false;
      this.timer = null;
      this.decorations = Decoration.none;
      this.arm();
    }

    arm() {
      clearTimeout(this.timer);
      this.timer = null;
      const { state } = this.view;
      if (state.readOnly || state.doc.length === 0) return;
      const sel = state.selection.main;
      if (!sel.empty) return;
      const line = state.doc.lineAt(sel.head);
      if (line.length !== 0) return;
      if (enclosingCodeblock(state, sel.head)) return;
      this.timer = setTimeout(() => {
        this.timer = null;
        this.visible = true;
        this.view.dispatch({ effects: showSlashHintEffect.of(true) });
      }, 1200);
    }

    buildDecorations(state) {
      if (!this.visible || !this.view.hasFocus || state.readOnly || state.doc.length === 0) {
        return Decoration.none;
      }
      const sel = state.selection.main;
      if (!sel.empty) return Decoration.none;
      const line = state.doc.lineAt(sel.head);
      if (line.length !== 0) return Decoration.none;
      return Decoration.set([
        Decoration.widget({
          widget: new SlashHintWidget(tr("Type '/' for commands…")),
          side: 1,
        }).range(line.from),
      ]);
    }

    update(update) {
      const triggered = update.transactions.some((tr) =>
        tr.effects.some((e) => e.is(showSlashHintEffect)),
      );
      if (update.docChanged || update.selectionSet || update.focusChanged) {
        this.visible = false;
        this.decorations = Decoration.none;
        if (this.view.hasFocus) this.arm();
        else clearTimeout(this.timer);
      } else if (triggered) {
        this.decorations = this.buildDecorations(update.state);
      }
    }

    destroy() {
      clearTimeout(this.timer);
    }
  },
  { decorations: (v) => v.decorations },
);
