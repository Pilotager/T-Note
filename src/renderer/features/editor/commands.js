import { editorNumbers } from './line-numbers';
import { liveMode } from './live-mode';
import { fold } from '../../lib/bridge';
import { tr, getLocale } from '../../lib/locale';
import { parseNote } from '../../lib/markdown';
import { noteMarkdownLink } from '../../lib/note-links';
import { getPluginSlashCommands } from '../../lib/plugin-runtime';
import { Compartment, EditorSelection, EditorState, Prec, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  WidgetType,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightTrailingWhitespace,
  highlightWhitespace,
  keymap,
  lineNumbers,
  placeholder,
  rectangularSelection,
  scrollPastEnd,
} from '@codemirror/view';
import { history, historyKeymap, defaultKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown';
import {
  syntaxTree,
  syntaxHighlighting,
  HighlightStyle,
  bracketMatching,
  defaultHighlightStyle,
  indentUnit,
} from '@codemirror/language';
import { search, searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import {
  autocompletion,
  completionKeymap,
  closeBrackets,
  closeBracketsKeymap,
  startCompletion,
} from '@codemirror/autocomplete';
import { tags as t } from '@lezer/highlight';
import {
  codeFenceCompletion,
  codeblockCopyButtonPlugin,
  codeblockDecorationsPlugin,
  slashLinePlaceholderPlugin,
} from './cm-codeblock';
import {
  fencedCodeHighlightPlugin,
  hostCompartment,
  hostFacet,
  inlineImageWidgetsExtension,
} from './cm-extensions';
import {
  alertCompletion,
  emojiCompletion,
  isInsideCode,
  markdownSyntaxDecorationsPlugin,
  tableCardDecorationsPlugin,
  taskMarkerExtension,
  unwrapAtCursorPlugin,
} from './cm-markdown-ui';
import { editingKeyExtensions, runEditorKeyCommand } from './keymap.js';
import { tableCommand } from './table-keys.js';

const RICH_HTML_RE = /<(?:a|b|strong|i|em|s|del|ul|ol|li|code|pre|table|h[1-6]|blockquote|hr|img)\b/i;
let htmlPasteMod = null;
let htmlPastePromise = null;
function loadHtmlPaste() {
  if (htmlPasteMod) return Promise.resolve(htmlPasteMod);
  if (!htmlPastePromise) {
    htmlPastePromise = import('./html-paste')
      .then((m) => {
        htmlPasteMod = m;
        return m;
      })
      .catch(() => {
        htmlPastePromise = null;
        return null;
      });
  }
  return htmlPastePromise;
}

export const insertions = {
  'Heading 1': '# ',
  'Heading 2': '## ',
  'Heading 3': '### ',
  'Bulleted list': '- ',
  'Numbered list': '1. ',
  'Task list': '- [ ] ',
  'Code block': '```\n\n```',
  Table: '| Column A | Column B |\n| --- | --- |\n|  |  |',
  Blockquote: '> ',
  'Horizontal rule': '---\n',
  'Note link': '[[',
  'Math equation': '$$\n\n$$',
  'Mermaid diagram': '```mermaid\nflowchart LR\n    A --> B\n```',
  'Note alert': '> [!NOTE]\n> ',
  'Tip alert': '> [!TIP]\n> ',
  'Warning alert': '> [!WARNING]\n> ',
};
const syntax = HighlightStyle.define([
  { tag: t.heading, color: 'var(--ed-heading)', fontWeight: '700' },
  {
    tag: [t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6],
    color: 'var(--ed-heading)',
    fontWeight: '700',
  },
  { tag: t.quote, color: 'var(--ed-quote, var(--ed-muted))', fontStyle: 'italic' },
  { tag: t.emphasis, color: 'var(--ed-emphasis)', fontStyle: 'italic' },
  { tag: t.strong, color: 'var(--ed-strong)', fontWeight: '700' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.contentSeparator, color: 'var(--ed-separator)', fontWeight: '700' },
  { tag: t.link, color: 'var(--ed-link)', textDecoration: 'underline', textUnderlinePosition: 'under' },
  { tag: t.url, color: 'var(--ed-url, var(--ed-link))' },
  { tag: t.monospace, color: 'var(--ed-code)' },
  { tag: t.meta, color: 'var(--ed-meta-token, var(--ed-mark))' },
  { tag: t.processingInstruction, color: 'var(--ed-mark)' },
]);
export function applyFormatting(view, name, ctx = {}) {
  if (!view || view.state.readOnly) return;
  const named = {
    bold: 'strong',
    italic: 'emphasize',
    strike: 'strikethrough',
    mark: 'toggle-inline-mark-tag',
    heading: 'toggle-heading-2',
    quote: 'toggle-blockquote',
    bullet: 'toggle-bulleted-list',
    numbered: 'toggle-numbered-list',
    task: 'toggle-task-list',
  };
  if (named[name] || (name === 'code' && !view.state.selection.main.empty)) {
    runEditorKeyCommand(view, 'core:' + (named[name] || 'toggle-inline-code'), ctx);
    view.focus();
    return;
  }
  if (name === 'code') {
    view.dispatch(
      view.state.changeByRange((r) => ({
        changes: { from: r.from, to: r.to, insert: '``' },
        range: EditorSelection.cursor(r.from + 1),
      })),
    );
  } else if (name === 'table') {
    view.dispatch(view.state.replaceSelection('\n' + insertions.Table + '\n'));
  } else if (name === 'insert-link') {
    view.dispatch(view.state.replaceSelection('[['));
    startCompletion(view);
  }
  view.focus();
}

export function tableStartLineAt(view) {
  if (!view) return null;
  const { doc, selection } = view.state;
  const line = doc.lineAt(selection.main.head);
  const qualifies = (t) => /^\s*\|.*\|\s*$/.test(t);
  if (!qualifies(line.text)) return null;
  let first = line.number;
  let last = line.number;
  while (first > 1 && qualifies(doc.line(first - 1).text)) first--;
  while (last < doc.lines && qualifies(doc.line(last + 1).text)) last++;
  if (first === last || !/^\s*\|\s*:?-{2,}/.test(doc.line(first + 1).text)) return null;
  return first;
}
export function tableAt(view) {
  if (!view) return null;
  const { doc, selection } = view.state,
    line = doc.lineAt(selection.main.head);
  const qualifies = (t) => /^\s*\|.*\|\s*$/.test(t);
  if (!qualifies(line.text)) return null;
  let first = line.number,
    last = line.number;
  while (first > 1 && qualifies(doc.line(first - 1).text)) first--;
  while (last < doc.lines && qualifies(doc.line(last + 1).text)) last++;
  if (first === last || !/^\s*\|\s*:?-{2,}/.test(doc.line(first + 1).text)) return null;
  const rows = [];
  for (let n = first; n <= last; n++)
    rows.push(
      doc
        .line(n)
        .text.trim()
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((x) => x.trim()),
    );
  const before = doc.sliceString(line.from, selection.main.head);
  const column = Math.min(rows[0].length - 1, Math.max(0, (before.match(/(?<!\\)\|/g) || []).length - 1));
  return { rows, row: line.number - first, column, first, last };
}
export function changeTable(view, command) {
  if (!view || view.state.readOnly) return;
  const ids = {
    'row-add': 'add-row',
    'col-add': 'add-column',
    'row-remove': 'delete-row',
    'col-remove': 'delete-column',
    'row-up': 'move-row-up',
    'row-down': 'move-row-down',
    'col-left': 'move-column-left',
    'col-right': 'move-column-right',
    format: 'format',
  };
  let id = ids[command];
  if (command === 'align') {
    const table = tableAt(view);
    if (!table) return;
    const value = table.rows[1]?.[table.column] || '---';
    id =
      value.startsWith(':') && value.endsWith(':')
        ? 'align-right'
        : value.startsWith(':')
          ? 'align-center'
          : value.endsWith(':')
            ? 'align-none'
            : 'align-left';
  }
  if (id) tableCommand(view, id);
  view.focus();
}

export const setSuggestion = StateEffect.define();
class SuggestionWidget extends WidgetType {
  constructor(text) {
    super();
    this.text = text;
  }
  eq(other) {
    return other.text === this.text;
  }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'ed-ghost';
    span.textContent = this.text;
    span.setAttribute('aria-label', tr('Next edit suggestion. Press Tab to accept.'));
    return span;
  }
}
const suggestionField = StateField.define({
  create: () => null,
  update(value, tr) {
    if (tr.docChanged || tr.selection) value = null;
    for (const e of tr.effects) if (e.is(setSuggestion)) value = e.value;
    return value;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (suggestion) =>
      suggestion
        ? Decoration.set([
            Decoration.widget({ widget: new SuggestionWidget(suggestion.text), side: 1 }).range(
              suggestion.from,
            ),
          ])
        : Decoration.none,
    ),
});
export function acceptSuggestion(v) {
  const value = v.state.field(suggestionField, false);
  if (!value) return false;
  v.dispatch({
    changes: { from: value.from, to: value.to, insert: value.text },
    effects: setSuggestion.of(null),
    selection: { anchor: value.from + value.text.length },
  });
  return true;
}
export function dismissSuggestion(v) {
  if (!v.state.field(suggestionField, false)) return false;
  v.dispatch({ effects: setSuggestion.of(null) });
  return true;
}
export const languageSettings = new Compartment();
const editorPhrases = [
  'Find',
  'Replace',
  'next',
  'previous',
  'all',
  'match case',
  'regexp',
  'by word',
  'replace',
  'replace all',
  'close',
  'Go to line',
  'go',
  'Completions',
  'current match',
  'on line',
  'Control character',
];
function buildEditorPlaceholder(text) {
  return () => {
    const fragment = document.createDocumentFragment();
    const anchor = document.createElement('span');
    anchor.className = 'cm-placeholder-anchor';
    anchor.textContent = '\u200B';
    const label = document.createElement('span');
    label.className = 'cm-placeholder-text';
    label.textContent = text;
    fragment.append(anchor, label);
    return fragment;
  };
}
export function languageExtensions(readonly = false) {
  const hint = tr('Write something…');
  return [
    EditorState.phrases.of(
      getLocale() === 'en' ? {} : Object.fromEntries(editorPhrases.map((key) => [key, tr(key)])),
    ),
    EditorView.contentAttributes.of({
      'aria-label': tr('Markdown editor'),
      ...(readonly ? {} : { 'aria-placeholder': hint }),
    }),
    readonly ? [] : placeholder(buildEditorPlaceholder(hint)),
  ];
}
const editorThemeStyles = {
  '.cm-selectionBackground': {
    backgroundColor: 'var(--ed-highlight-inactive, var(--ed-highlight))',
  },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: 'var(--ed-highlight)',
  },
  '.cm-content ::selection': {
    backgroundColor: 'transparent',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--ed-fg)',
  },
  '&.cm-focused .cm-matchingBracket': {
    backgroundColor: 'var(--ed-bracket-match, transparent)',
  },
};
const lightEditorTheme = EditorView.theme(editorThemeStyles, { dark: false });
const darkEditorTheme = EditorView.theme(editorThemeStyles, { dark: true });

export const displaySettings = new Compartment();
export function displayExtensions(prefs = {}, api, vimMod = null) {
  const tabSize = prefs.editorTabSize === 4 ? 4 : 2;
  const activeVim = prefs.vimMode ? vimMod || api?.current?.vimMod : null;
  const relative = !!(activeVim && prefs.vimRelativeLineNumbers);
  return [
    api?.current?.dark ? darkEditorTheme : lightEditorTheme,
    EditorState.tabSize.of(tabSize),
    indentUnit.of(' '.repeat(tabSize)),
    EditorView.contentAttributes.of({
      spellcheck: prefs.spellcheck === true ? 'true' : 'false',
      'aria-multiline': 'true',
    }),
    prefs.scrollPastEnd !== false ? scrollPastEnd() : [],
    prefs.inlineImageWidgets !== false ? inlineImageWidgetsExtension() : [],
    prefs.showInvisibleChars === true ? highlightWhitespace() : [],
    prefs.highlightTrailingWhitespace === true ? highlightTrailingWhitespace() : [],
    activeVim ? activeVim.vimExtensions() : [],
    prefs.livePreview ? liveMode : [],
    prefs.wrapLines !== false ? EditorView.lineWrapping : [],
    prefs.wrapLines !== false && prefs.unwrapAtCursor === true ? unwrapAtCursorPlugin : [],
    prefs.showLineNumbers === true
      ? [
          relative || prefs.livePreview ? editorNumbers(relative, prefs.livePreview) : lineNumbers(),
          highlightActiveLineGutter(),
        ]
      : [],
  ];
}
function wikiEnd(v, to) {
  return to + (v.state.sliceDoc(to, to + 2).match(/^\]{1,2}/)?.[0].length || 0);
}
const wikiPreviewCache = new Map();
function cacheWikiPreview(key, body) {
  wikiPreviewCache.delete(key);
  wikiPreviewCache.set(key, body);
  if (wikiPreviewCache.size > 48) {
    wikiPreviewCache.delete(wikiPreviewCache.keys().next().value);
  }
}
function renderWikiPreviewNode(body, hostCurrent) {
  if (!body || !hostCurrent) return null;
  const wrap = document.createElement('div');
  wrap.className = 'cm-note-link-preview ed-preview';
  const excerpt = body.length > 2400 ? body.slice(0, 2400) + '\n\n…' : body;
  wrap.innerHTML = parseNote(excerpt, hostCurrent.assetUrl, {
    notes: hostCurrent.notes,
    tags: hostCurrent.tags,
  }).html;
  return wrap;
}
export function createExtensions(api) {
  const complete = (context) => {
    const hostApi = context.state.facet(hostFacet);
    if (!hostApi?.current) return null;
    const wiki = context.matchBefore(/\[\[[^\]\n]*$/);
    if (wiki && !isInsideCode(context.state, context.pos)) {
      const q = wiki.text.slice(2).toLowerCase();
      const bookById = new Map(hostApi.current.books.map((b) => [b.id, b.name]));
      const options = hostApi.current.notes
        .filter(
          (n) =>
            !n.trashed &&
            n.id !== hostApi.current.note?.id &&
            (n.title || tr('Untitled')).toLowerCase().includes(q),
        )
        .slice(0, 100)
        .map((n) => ({
          label: n.title || tr('Untitled'),
          detail: bookById.get(n.bookId),
          type: 'reference',
          info:
            typeof n.body === 'string'
              ? n.body
                ? () => renderWikiPreviewNode(n.body, hostApi.current)
                : undefined
              : async () => {
                  const cacheKey = n.id + ':' + (n.updatedAt || 0);
                  let body = wikiPreviewCache.get(cacheKey);
                  if (body === undefined) {
                    try {
                      const full = await fold.command('note.get', { id: n.id });
                      body = typeof full?.body === 'string' ? full.body : n.excerpt || '';
                    } catch {
                      body = n.excerpt || '';
                    }
                    cacheWikiPreview(cacheKey, body);
                  }
                  return renderWikiPreviewNode(body, hostApi.current);
                },
          apply: (view, _, from, to) =>
            view.dispatch({
              changes: { from: from - 2, to: wikiEnd(view, to), insert: noteMarkdownLink(n) },
              selection: { anchor: from - 2 + noteMarkdownLink(n).length },
            }),
        }));
      const title = wiki.text.slice(2).trim();
      if (
        title &&
        !hostApi.current.notes.some(
          (n) => !n.trashed && (n.title || '').toLowerCase() === title.toLowerCase(),
        )
      ) {
        options.push({
          label: tr('Create “{name}”', { name: title }),
          type: 'keyword',
          apply: (v, _, from, to) =>
            v.state.facet(hostFacet)?.current?.createLinkedNote(v, from - 2, wikiEnd(v, to), title),
        });
      }
      return { from: wiki.from + 2, options, filter: false };
    }
    const slash = context.matchBefore(/^\s*\/[\p{L}\p{N}_ ]*$/u);
    if (slash && !isInsideCode(context.state, context.pos)) {
      const q = slash.text.trim().slice(1).toLowerCase();
      const allSlash = [
        ...Object.entries(insertions),
        ['Decision', null],
        ...getPluginSlashCommands().map((c) => [c.label, c.insert]),
      ];
      return {
        from: slash.from,
        to: slash.to,
        filter: false,
        options: allSlash
          .filter(([name]) => (name + ' ' + tr(name)).toLowerCase().includes(q))
          .map(([label, text]) => ({
            label: tr(label),
            type: 'keyword',
            apply: (v, _, from, to) => {
              if (text === null) {
                hostApi.current.command('insertDecision', { from, to });
                return;
              }
              const caret = text.indexOf('\n\n');
              v.dispatch({
                changes: { from, to, insert: text },
                selection: { anchor: from + (caret >= 0 ? caret + 1 : text.length) },
              });
              if (text === '[[') startCompletion(v);
            },
          })),
      };
    }
    const fence = codeFenceCompletion(context);
    if (fence) return fence;
    const alert = alertCompletion(context);
    if (alert) return alert;
    const emoji = emojiCompletion(context);
    if (emoji) return emoji;
    return null;
  };
  return [
    hostCompartment.of(hostFacet.of(api)),
    languageSettings.of(languageExtensions(api.current.readonly)),
    suggestionField,
    ...editingKeyExtensions,
    EditorView.editorAttributes.of((view) => ({
      class: [
        view.state.field(suggestionField, false) ? 'cm-nes-active' : '',
        !view.state.selection.main.empty ? 'has-selection' : '',
      ]
        .filter(Boolean)
        .join(' '),
    })),
    history(),
    drawSelection(),
    rectangularSelection(),
    highlightActiveLine(),
    displaySettings.of(displayExtensions(api.current.prefs, api)),
    EditorState.allowMultipleSelections.of(true),
    markdown({ base: markdownLanguage }),
    codeblockDecorationsPlugin,
    tableCardDecorationsPlugin,
    markdownSyntaxDecorationsPlugin,
    taskMarkerExtension,
    fencedCodeHighlightPlugin,
    codeblockCopyButtonPlugin,
    slashLinePlaceholderPlugin,
    bracketMatching(),
    syntaxHighlighting(syntax),
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    search({ top: true }),
    highlightSelectionMatches(),
    autocompletion({ override: [complete], activateOnTypingDelay: 60, interactionDelay: 0 }),
    closeBrackets(),
    Prec.highest(
      keymap.of([
        { key: 'Tab', run: acceptSuggestion },
        { key: 'Escape', run: dismissSuggestion },
      ]),
    ),
    keymap.of([
      ...completionKeymap,
      ...markdownKeymap,
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      indentWithTab,
    ]),
    EditorView.updateListener.of((update) => {
      const hostApi = update.state.facet(hostFacet);
      if (!hostApi?.current) return;
      if (
        hostApi.current.prefs.typewriter &&
        update.view.hasFocus &&
        !update.view.composing &&
        (update.docChanged || update.selectionSet)
      ) {
        const v = update.view;
        cancelAnimationFrame(hostApi.current.centerFrame);
        hostApi.current.centerFrame = requestAnimationFrame(() => {
          if (v.dom.isConnected && v.hasFocus && !v.composing)
            v.dispatch({ effects: EditorView.scrollIntoView(v.state.selection.main.head, { y: 'center' }) });
        });
      }
      if (update.docChanged && !hostApi.current.applyingExternal) {
        if (update.view.composing) {
          hostApi.current.dirtyDuringComposition = true;
        } else {
          hostApi.current.dirtyDuringComposition = false;
          hostApi.current.onEdit({ body: update.state.doc.toString() }, update);
        }
      }
      if (!update.view.composing && (update.selectionSet || update.docChanged || update.focusChanged))
        hostApi.current.selectionChanged(update.view);
    }),
    EditorView.domEventHandlers({
      compositionend: (_e, v) => {
        const hostApi = v.state.facet(hostFacet);
        if (!hostApi?.current) return false;
        requestAnimationFrame(() => {
          const live = v.state.facet(hostFacet)?.current;
          if (!live || !v.dom.isConnected || v.composing) return;
          if (live.dirtyDuringComposition) {
            live.dirtyDuringComposition = false;
            live.onEdit({ body: v.state.doc.toString() });
          } else if (typeof live.pendingExternalBody === 'string') {
            const nextBody = live.pendingExternalBody;
            live.pendingExternalBody = null;
            if (v.state.doc.toString() !== nextBody) {
              live.applyingExternal = true;
              try {
                v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: nextBody } });
              } finally {
                live.applyingExternal = false;
              }
            }
          }
        });
        return false;
      },
      mousedown: (e, v) => {
        const hostApi = v.state.facet(hostFacet);
        if (!hostApi?.current || !e.metaKey || e.button !== 0) return false;
        const at = v.posAtCoords({ x: e.clientX, y: e.clientY });
        if (at === null) return false;
        const line = v.state.doc.lineAt(at),
          offset = at - line.from;
        for (const match of line.text.matchAll(/!?\[[^\]]*\]\(([^)\s]+)\)/g)) {
          if (match.index <= offset && offset <= match.index + match[0].length) {
            const link = match[1];
            if (/^t-note:\/\/note[/:]/i.test(link) || link.startsWith('#') || /^https?:/i.test(link)) {
              e.preventDefault();
              hostApi.current.followLink(link);
              return true;
            }
          }
        }
        return false;
      },
      paste: (e, v) => {
        const hostApi = v.state.facet(hostFacet);
        if (!hostApi?.current || v.state.readOnly) return false;
        const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'));
        if (files.length) {
          hostApi.current.insertFiles(files, v);
          e.preventDefault();
          return true;
        }
        const text = e.clipboardData?.getData('text/plain') || '',
          trimmed = text.trim(),
          sel = v.state.selection.main;
        if (hostApi.current.plainPasteNext) {
          hostApi.current.plainPasteNext = false;
          v.dispatch(v.state.replaceSelection(text), { userEvent: 'input.paste', scrollIntoView: true });
          e.preventDefault();
          return true;
        }
        if (text && ['plain', 'clean'].includes(hostApi.current.prefs.pasteMode)) {
          const content =
            hostApi.current.prefs.pasteMode === 'clean'
              ? text
                  .replace(/\u00a0/g, ' ')
                  .replace(/[\t ]+$/gm, '')
                  .replace(/\n{3,}/g, '\n\n')
                  .trim()
              : text;
          v.dispatch(v.state.replaceSelection(content), { userEvent: 'input.paste', scrollIntoView: true });
          e.preventDefault();
          return true;
        }
        if (sel.empty && /^https?:\/\/[^\s<>]+$/i.test(trimmed)) {
          e.preventDefault();
          v.dispatch(v.state.replaceSelection(trimmed));
          hostApi.current.offerPastedLink({
            url: trimmed,
            from: sel.from,
            to: sel.from + trimmed.length,
            id: hostApi.current.note.id,
          });
          return true;
        }
        if (!sel.empty && /^https?:\/\/[^\s<>]+$/i.test(trimmed)) {
          const name = v.state.sliceDoc(sel.from, sel.to);
          v.dispatch(
            v.state.replaceSelection(
              '[' +
                name.replace(/([\[\]])/g, '\\$1') +
                '](' +
                trimmed.replace(/[()]/g, encodeURIComponentSafe) +
                ')',
            ),
          );
          e.preventDefault();
          return true;
        }
        const html = e.clipboardData?.getData('text/html') || '';
        if (html && RICH_HTML_RE.test(html)) {
          let inCode = false;
          for (let cur = syntaxTree(v.state).resolveInner(sel.from, -1); cur; cur = cur.parent) {
            if (['FencedCode', 'CodeBlock', 'InlineCode', 'CodeText'].includes(cur.type.name)) {
              inCode = true;
              break;
            }
          }
          if (!inCode) {
            const bullet = hostApi.current.prefs?.bulletListMarker || '-';
            if (htmlPasteMod) {
              const converted = htmlPasteMod.convertHtmlToMarkdown(html, bullet);
              if (converted) {
                v.dispatch(v.state.replaceSelection(converted), {
                  userEvent: 'input.paste',
                  scrollIntoView: true,
                });
                e.preventDefault();
                return true;
              }
            } else {
              e.preventDefault();
              const fallbackPlain = text;
              void loadHtmlPaste().then((mod) => {
                if (!v.dom?.isConnected) return;
                const converted = mod?.convertHtmlToMarkdown(html, bullet);
                const insertText = converted || fallbackPlain;
                if (insertText) {
                  v.dispatch(v.state.replaceSelection(insertText), {
                    userEvent: 'input.paste',
                    scrollIntoView: true,
                  });
                }
              });
              return true;
            }
          }
        }
        return false;
      },
      drop: (e, v) => {
        const hostApi = v.state.facet(hostFacet);
        if (!hostApi?.current || v.state.readOnly) return false;
        const files = Array.from(e.dataTransfer?.files || []).filter((f) => f.type.startsWith('image/'));
        if (!files.length) return false;
        e.preventDefault();
        const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos != null) v.dispatch({ selection: { anchor: pos } });
        hostApi.current.insertFiles(files, v);
        return true;
      },
    }),
  ];
}
function encodeURIComponentSafe(c) {
  return c === '(' ? '%28' : '%29';
}
