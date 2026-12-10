import { ensureLanguage, hljs, onHljsReady } from '../../lib/hljs';
import { Compartment, Facet, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { cssImageDimension, parseFenceMeta, parseImageSize } from '../../lib/markdown-helpers';

export const hostFacet = Facet.define({ combine: (values) => values[0] });
export const hostCompartment = new Compartment();

const IMAGE_LINE_RE = /!\[((?:\\.|[^\]\n])*)\]\(\s*(?:<([^>\n]+)>|([^\s)\n]+))(?:\s+[^)\n]*)?\)/g;

function collectHljsSpans(node, offset, spans) {
  let cursor = offset;
  for (const child of node.children || []) {
    if (typeof child === 'string') {
      cursor += child.length;
    } else if (child && typeof child === 'object') {
      const start = cursor;
      cursor = collectHljsSpans(child, start, spans);
      if (child.scope && cursor > start) {
        const cls = child.scope
          .split('.')
          .filter(Boolean)
          .map((part) => 'hljs-' + part)
          .join(' ');
        if (cls) spans.push({ from: start, to: cursor, cls });
      }
    }
  }
  return cursor;
}

function buildFencedCodeDecorations(view) {
  const ranges = [];
  const doc = view.state.doc;
  const tree = syntaxTree(view.state);
  const visited = new Set();

  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(node) {
        if (node.name !== 'FencedCode') return;
        if (visited.has(node.from)) return false;
        visited.add(node.from);

        const openLine = doc.lineAt(node.from);
        const closeLine = doc.lineAt(Math.max(node.from, node.to - 1));
        if (closeLine.number <= openLine.number) return false;

        const openMatch = openLine.text.match(/^\s*(?:`{3,}|~{3,})(.*)$/);
        if (!openMatch) return false;
        const { lang } = parseFenceMeta(openMatch[1]);
        if (!lang || lang === 'mermaid') return false;
        if (!hljs.getLanguage(lang)) {
          ensureLanguage(lang);
          return false;
        }

        const codeFrom = openLine.to + 1;
        const hasClosingFence = /^\s*(?:`{3,}|~{3,})\s*$/.test(closeLine.text);
        const codeTo = hasClosingFence ? Math.max(codeFrom, closeLine.from - 1) : closeLine.to;
        if (codeTo <= codeFrom || codeTo - codeFrom > 40000) return false;

        const code = doc.sliceString(codeFrom, codeTo);
        let root;
        try {
          root = hljs.highlight(code, { language: lang, ignoreIllegals: true })._emitter?.rootNode;
        } catch {
          return false;
        }
        if (!root) return false;

        const spans = [];
        collectHljsSpans(root, codeFrom, spans);
        for (const s of spans) {
          if (s.from < s.to && s.from >= codeFrom && s.to <= codeTo) {
            ranges.push(s);
          }
        }
        return false;
      },
    });
  }

  ranges.sort((a, b) => a.from - b.from || b.to - a.to);
  const builder = new RangeSetBuilder();
  for (const r of ranges) {
    builder.add(r.from, r.to, Decoration.mark({ class: r.cls }));
  }
  return builder.finish();
}

const hljsRefreshEffect = StateEffect.define();

export const fencedCodeHighlightPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.view = view;
      this.decorations = buildFencedCodeDecorations(view);
      this.off = onHljsReady(() => {
        this.view.dispatch({ effects: hljsRefreshEffect.of(true) });
      });
    }
    update(update) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state) ||
        update.transactions.some((tr) => tr.effects.some((e) => e.is(hljsRefreshEffect)))
      ) {
        this.decorations = buildFencedCodeDecorations(update.view);
      }
    }
    destroy() {
      this.off?.();
    }
  },
  { decorations: (v) => v.decorations },
);

class InlineImageWidget extends WidgetType {
  constructor(src, rawSrc, alt, width, height) {
    super();
    this.src = src;
    this.rawSrc = rawSrc;
    this.alt = alt;
    this.width = width;
    this.height = height;
  }
  eq(other) {
    return (
      other.src === this.src &&
      other.rawSrc === this.rawSrc &&
      other.alt === this.alt &&
      other.width === this.width &&
      other.height === this.height
    );
  }
  toDOM(view) {
    const wrap = document.createElement('div');
    wrap.className = 'ed-inline-img-wrap';
    const img = document.createElement('img');
    img.className = 'ed-inline-img';
    img.src = this.src;
    img.dataset.originalSrc = this.rawSrc;
    img.alt = this.alt;
    img.loading = 'lazy';
    const cssW = cssImageDimension(this.width);
    const cssH = cssImageDimension(this.height);
    if (cssW) img.style.width = cssW;
    if (cssH) img.style.height = cssH;
    img.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      view.state.facet(hostFacet)?.current?.openMedia?.({ src: img.currentSrc || this.src, alt: this.alt });
    });
    img.addEventListener('error', () => {
      wrap.classList.add('broken');
    });
    wrap.appendChild(img);
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

function buildInlineImageDecorations(state) {
  const builder = new RangeSetBuilder();
  const doc = state.doc;
  const assetUrl = state.facet(hostFacet)?.current?.assetUrl;
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i);
    const fence = line.text.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      const ch = fence[1][0];
      const len = fence[1].length;
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
        fenceLen = len;
      } else if (ch === fenceChar && len >= fenceLen && /^\s*(`{3,}|~{3,})\s*$/.test(line.text)) {
        inFence = false;
      }
      continue;
    }
    if (inFence || !line.text.includes('![')) continue;

    IMAGE_LINE_RE.lastIndex = 0;
    let match;
    while ((match = IMAGE_LINE_RE.exec(line.text)) !== null) {
      const rawSrc = match[2] || match[3] || '';
      if (!/^(?:t-note-asset:\/\/|https?:\/\/|data:image\/)/i.test(rawSrc)) continue;
      const resolved = assetUrl ? assetUrl(rawSrc) || rawSrc : rawSrc;
      const alt = match[1] || '';
      const { width, height } = parseImageSize(alt);
      builder.add(
        line.to,
        line.to,
        Decoration.widget({
          widget: new InlineImageWidget(resolved, rawSrc, alt, width, height),
          block: true,
          side: 1,
        }),
      );
    }
  }
  return builder.finish();
}

export function inlineImageWidgetsExtension() {
  return StateField.define({
    create(state) {
      return buildInlineImageDecorations(state);
    },
    update(value, tr) {
      if (!tr.docChanged) return value;
      return buildInlineImageDecorations(tr.state);
    },
    provide: (field) => EditorView.decorations.from(field),
  });
}

export function imageAtCursor(state) {
  const sel = state.selection.main;
  if (!sel.empty) return null;
  const line = state.doc.lineAt(sel.head);
  const offset = sel.head - line.from;
  IMAGE_LINE_RE.lastIndex = 0;
  let match;
  while ((match = IMAGE_LINE_RE.exec(line.text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (offset >= start && offset <= end) {
      const alt = match[1] || '';
      const src = match[2] || match[3] || '';
      const { width, height } = parseImageSize(alt);
      return {
        from: line.from + start,
        to: line.from + end,
        altFrom: line.from + start + 2,
        altTo: line.from + start + 2 + alt.length,
        alt,
        src,
        width: width || 'auto',
        height: height || '',
      };
    }
  }
  return null;
}

export function linkAtCursor(state) {
  const sel = state.selection.main;
  if (!sel.empty) return null;
  if (imageAtCursor(state)) return null;
  const line = state.doc.lineAt(sel.head);
  const offset = sel.head - line.from;

  const mdLinkRe = /(?<!!)\[((?:\\.|[^\]\n])*)\]\(\s*(?:<([^>\n]+)>|([^\s)\n]+))(?:\s+[^)\n]*)?\)/g;
  for (const m of line.text.matchAll(mdLinkRe)) {
    const start = m.index;
    const end = start + m[0].length;
    if (offset >= start && offset <= end) {
      const url = m[2] || m[3] || '';
      if (/^(?:https?:|mailto:|#|t-note:\/\/note[/:])/i.test(url)) {
        return {
          from: line.from + start,
          to: line.from + end,
          url,
          isNote: /^t-note:\/\/note[/:]/i.test(url) || url.startsWith('#'),
        };
      }
    }
  }

  const bareRe = /(?:https?:\/\/|t-note:\/\/note[/:])[^\s<>()]+/gi;
  for (const m of line.text.matchAll(bareRe)) {
    const start = m.index;
    const end = start + m[0].length;
    if (offset >= start && offset <= end) {
      const url = m[0].replace(/[.,;:!?]+$/, '');
      return {
        from: line.from + start,
        to: line.from + start + url.length,
        url,
        isNote: /^t-note:\/\/note[/:]/i.test(url),
      };
    }
  }
  return null;
}
