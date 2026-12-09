import { ChangeSet, EditorSelection, StateEffect, StateField } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import * as cm from '@codemirror/commands';
import * as search from '@codemirror/search';
import { syntaxTree } from '@codemirror/language';
import {
  closeCompletion,
  acceptCompletion,
  moveCompletionSelection,
  completionStatus,
  deleteBracketPair,
  startCompletion,
} from '@codemirror/autocomplete';
import { insertNewlineContinueMarkup, deleteMarkupBackward } from '@codemirror/lang-markdown';
import { tableCommand, tableKeyExtensions } from './table-keys.js';

const overwrite = StateEffect.define();
const overwriteState = StateField.define({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(overwrite)) value = effect.value;
    return value;
  },
});
export const editingKeyExtensions = [
  ...tableKeyExtensions,
  overwriteState,
  EditorView.domEventHandlers({
    beforeinput(event,view) {
      const state=view.state, selection=state.selection;
      if (event.inputType!=='insertText'||!event.cancelable||event.isComposing||view.composing||
          typeof event.data!=='string'||state.readOnly||state.doc.lines===1||
          selection.ranges.length!==1||selection.main.from!==0||selection.main.to!==state.doc.length) return false;
      // Chromium can leave a trailing block/newline when replacing a selection
      // covering multiple contenteditable blocks. Use the authoritative CM range.
      const insert=()=>state.update(state.replaceSelection(event.data),{userEvent:'input.type',scrollIntoView:true});
      for(const handler of state.facet(EditorView.inputHandler)){
        if(handler(view,0,state.doc.length,event.data,insert))return true;
      }
      view.dispatch(insert());
      return true;
    }
  }),
  EditorView.editorAttributes.of((view) => ({
    class: [
      view.state.field(overwriteState) ? 'cm-overwrite' : '',
      completionStatus(view.state) === 'active' ? 'autocomplete-active' : '',
    ]
      .filter(Boolean)
      .join(' '),
  })),
  EditorView.inputHandler.of((view, from, to, text) => {
    if (
      !view.state.field(overwriteState) ||
      view.composing ||
      view.state.readOnly ||
      from !== to ||
      text.includes('\n')
    )
      return false;
    view.dispatch(
      view.state.changeByRange((r) => {
        const end = r.empty ? Math.min(r.to + text.length, view.state.doc.lineAt(r.to).to) : r.to;
        return {
          changes: { from: r.from, to: end, insert: text },
          range: EditorSelection.cursor(r.from + text.length),
        };
      }),
      { userEvent: 'input.type', scrollIntoView: true },
    );
    return true;
  }),
];
const direct = {
  'go-char-left': cm.cursorCharLeft,
  'go-char-right': cm.cursorCharRight,
  'go-group-left': cm.cursorGroupLeft,
  'go-group-right': cm.cursorGroupRight,
  'go-syntax-left': cm.cursorSyntaxLeft,
  'go-syntax-right': cm.cursorSyntaxRight,
  'go-subword-left': cm.cursorSubwordBackward,
  'go-subword-right': cm.cursorSubwordForward,
  'go-line-up': cm.cursorLineUp,
  'go-line-down': cm.cursorLineDown,
  'go-line-start': cm.cursorLineStart,
  'go-line-end': cm.cursorLineEnd,
  'go-line-left': cm.cursorLineBoundaryLeft,
  'go-line-right': cm.cursorLineBoundaryRight,
  'go-doc-start': cm.cursorDocStart,
  'go-doc-end': cm.cursorDocEnd,
  'go-page-up': cm.cursorPageUp,
  'go-page-down': cm.cursorPageDown,
  'go-matching-bracket': cm.cursorMatchingBracket,
  'select-char-left': cm.selectCharLeft,
  'select-char-right': cm.selectCharRight,
  'select-group-left': cm.selectGroupLeft,
  'select-group-right': cm.selectGroupRight,
  'select-syntax-left': cm.selectSyntaxLeft,
  'select-syntax-right': cm.selectSyntaxRight,
  'select-subword-left': cm.selectSubwordBackward,
  'select-subword-right': cm.selectSubwordForward,
  'select-line-up': cm.selectLineUp,
  'select-line-down': cm.selectLineDown,
  'select-lines-upward': cm.addCursorAbove,
  'select-lines-downward': cm.addCursorBelow,
  'select-line-start': cm.selectLineStart,
  'select-line-end': cm.selectLineEnd,
  'select-line-left': cm.selectLineBoundaryLeft,
  'select-line-right': cm.selectLineBoundaryRight,
  'select-doc-start': cm.selectDocStart,
  'select-doc-end': cm.selectDocEnd,
  'select-page-up': cm.selectPageUp,
  'select-page-down': cm.selectPageDown,
  'select-matching-bracket': cm.selectMatchingBracket,
  'select-parent-syntax': cm.selectParentSyntax,
  'select-line': cm.selectLine,
  'select-all': cm.selectAll,
  'select-next-occurrence': search.selectNextOccurrence,
  'select-selection-matches': search.selectSelectionMatches,
  'single-selection': cm.simplifySelection,
  'undo-selection': cm.undoSelection,
  'redo-selection': cm.redoSelection,
  'find-next': search.findNext,
  'find-prev': search.findPrevious,
  'clear-find': search.closeSearchPanel,
  'jump-to-line': search.gotoLine,
  'start-completion': startCompletion,
  'close-completion': closeCompletion,
  'move-completion-selection-down': moveCompletionSelection(true),
  'move-completion-selection-up': moveCompletionSelection(false),
  'move-completion-selection-page-down': moveCompletionSelection(true, 'page'),
  'move-completion-selection-page-up': moveCompletionSelection(false, 'page'),
};
const edits = {
  'delete-char-after': cm.deleteCharForward,
  'delete-char-before': (v) => deleteBracketPair(v) || deleteMarkupBackward(v) || cm.deleteCharBackward(v),
  'delete-group-before': cm.deleteGroupBackward,
  'delete-group-after': cm.deleteGroupForward,
  'delete-word-after': cm.deleteGroupForward,
  'delete-word-before': cm.deleteGroupBackward,
  'delete-wrapped-line-left': cm.deleteLineBoundaryBackward,
  'delete-wrapped-line-right': cm.deleteLineBoundaryForward,
  'kill-line': cm.deleteLineBoundaryForward,
  'delete-line': cm.deleteLine,
  'copy-line-up': cm.copyLineUp,
  'copy-line-down': cm.copyLineDown,
  'move-line-up': cm.moveLineUp,
  'move-line-down': cm.moveLineDown,
  'toggle-comment': cm.toggleComment,
  'toggle-line-comment': cm.toggleLineComment,
  'transpose-chars': cm.transposeChars,
  'new-line': cm.insertNewline,
  'new-line-continue-markup': (v) => insertNewlineContinueMarkup(v) || cm.insertNewlineAndIndent(v),
  'insert-blank-line': cm.insertBlankLine,
  'open-line': cm.splitLine,
  'indent-more': cm.indentMore,
  'indent-less': cm.indentLess,
  indent: (v) => adjustListIndent(v, true) || cm.indentMore(v),
  unindent: (v) => adjustListIndent(v, false) || cm.indentLess(v),
  'replace-next': search.replaceNext,
  'replace-all': search.replaceAll,
  'accept-completion': acceptCompletion,
  undo: cm.undo,
  redo: cm.redo,
};
function selectedLines(view) {
  const { doc, selection } = view.state;
  const groups = [];
  for (const r of selection.ranges) {
    const first = doc.lineAt(r.from).number;
    const last = doc.lineAt(r.empty ? r.to : r.to - 1).number;
    const prev = groups.at(-1);
    if (prev && first <= prev.last) prev.last = Math.max(prev.last, last);
    else groups.push({ first, last });
  }
  return groups;
}
function listItem(text) {
  const match = /^( *)([-*+]|\d+[.)])([ \t]+)(.*)$/.exec(text);
  return match
    ? {
        indent: match[1].length,
        content: match[1].length + match[2].length + match[3].length,
        marker: match[2],
      }
    : null;
}
function adjustListIndent(view, inward) {
  const { state } = view,
    doc = state.doc,
    edits = [],
    affected = [];
  for (const { first, last } of selectedLines(view)) {
    const firstLine = doc.line(first),
      item = listItem(firstLine.text);
    if (!item) continue;
    let inCode = false;
    for (
      let node = syntaxTree(state).resolveInner(firstLine.from + item.content, -1);
      node;
      node = node.parent
    )
      if (['FencedCode', 'CodeBlock'].includes(node.name)) inCode = true;
    if (inCode) continue;
    let target;
    for (let i = first - 1; i >= 1; i--) {
      const text = doc.line(i).text;
      if (!text.trim()) continue;
      const parent = listItem(text),
        indent = text.length - text.trimStart().length;
      if (indent > item.indent || (!inward && indent === item.indent)) continue;
      if (parent) {
        if (inward && (parent.indent === item.indent || parent.content > item.indent))
          target = parent.content;
        if (!inward && parent.indent < item.indent) target = parent.indent;
      }
      break;
    }
    if (target === undefined) continue;
    const delta = target - item.indent;
    for (let i = first; i <= last; i++) {
      const line = doc.line(i);
      if (!line.text.trim()) continue;
      const indent = line.text.length - line.text.trimStart().length;
      edits.push({
        from: line.from,
        to: line.from + indent,
        insert: ' '.repeat(Math.max(0, indent + delta)),
      });
    }
    if (/^\d/.test(item.marker)) affected.push({ first, last, old: item.indent, target });
  }
  if (!edits.length) return false;
  const indentChange = state.changes(edits),
    updated = indentChange.apply(doc),
    numbers = new Map();
  function renumber(near, depth, moved) {
    const peers = [];
    for (let i = near; i >= 1; i--) {
      const line = updated.line(i),
        item = listItem(line.text);
      if (!line.text.trim() || line.text.length - line.text.trimStart().length > depth) continue;
      if (!item || item.indent !== depth || !/^\d/.test(item.marker)) break;
      peers.unshift(i);
    }
    for (let i = near + 1; i <= updated.lines; i++) {
      const line = updated.line(i),
        item = listItem(line.text);
      if (!line.text.trim() || line.text.length - line.text.trimStart().length > depth) continue;
      if (!item || item.indent !== depth || !/^\d/.test(item.marker)) break;
      peers.push(i);
    }
    if (!peers.length) return;
    const start = moved.has(peers[0]) ? 1 : parseInt(listItem(updated.line(peers[0]).text).marker, 10);
    peers.forEach((n, i) => {
      const line = updated.line(n),
        item = listItem(line.text),
        number = item.marker.slice(0, -1),
        at = line.from + depth;
      if (number !== String(start + i))
        numbers.set(at, { from: at, to: at + number.length, insert: String(start + i) });
    });
  }
  for (const { first, last, old, target } of affected) {
    const moved = new Set(Array.from({ length: last - first + 1 }, (_, i) => first + i));
    renumber(first, target, moved);
    if (first > 1) renumber(first - 1, old, moved);
  }
  const changes = indentChange.compose(
    ChangeSet.of(
      [...numbers.values()].sort((a, b) => a.from - b.from),
      updated.length,
    ),
  );
  view.dispatch({
    changes,
    selection: state.selection.map(changes, 1),
    userEvent: inward ? 'input.indent' : 'delete.dedent',
    scrollIntoView: true,
  });
  return true;
}
function sortLines(view, id) {
  const doc = view.state.doc,
    descending = id.startsWith('reverse-'),
    insensitive = id.endsWith('-insensitive');
  const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const edits = [],
    ranges = [];
  for (const { first, last } of selectedLines(view)) {
    if (first === last) continue;
    const from = doc.line(first).from,
      to = doc.line(last).to;
    const lines = doc
      .sliceString(from, to)
      .split('\n')
      .sort(
        (a, b) =>
          (descending ? -1 : 1) *
          ((insensitive ? compare(a.toUpperCase(), b.toUpperCase()) : 0) || compare(a, b)),
      );
    edits.push({ from, to, insert: lines.join('\n') });
    ranges.push(EditorSelection.range(from, to));
  }
  if (edits.length)
    view.dispatch({
      changes: edits,
      selection: EditorSelection.create(ranges),
      userEvent: 'move.sort',
      scrollIntoView: true,
    });
}
function findUnder(view, previous) {
  const { state } = view,
    main = state.selection.main,
    sel = main.empty ? state.wordAt(main.head) : main;
  if (!sel || sel.empty) return false;
  const value = state.sliceDoc(sel.from, sel.to),
    text = state.doc.toString();
  let pos = previous
    ? sel.from >= value.length
      ? text.lastIndexOf(value, sel.from - value.length)
      : -1
    : text.indexOf(value, sel.to);
  if (pos < 0) pos = previous ? text.lastIndexOf(value) : text.indexOf(value);
  if (pos < 0) return false;
  view.dispatch({
    selection: EditorSelection.single(pos, pos + value.length),
    scrollIntoView: true,
    userEvent: 'select.search',
  });
  return true;
}
function editEachLine(view, fn) {
  const changes = [];
  for (const { first, last } of selectedLines(view)) {
    const lines = Array.from({ length: last - first + 1 }, (_, i) => view.state.doc.line(first + i));
    for (const [i, line] of lines.entries()) {
      const next = fn(line.text, i, lines);
      if (line.text !== next) changes.push({ from: line.from, to: line.to, insert: next });
    }
  }
  if (changes.length) view.dispatch({ changes, userEvent: 'input.format', scrollIntoView: true });
}
const marks = {
  strong: ['**', '**', 'StrongEmphasis'],
  emphasize: ['*', '*', 'Emphasis'],
  strikethrough: ['~~', '~~', 'Strikethrough'],
  'toggle-inline-code': ['`', '`', 'InlineCode'],
  'toggle-inline-mark-tag': ['<mark>', '</mark>', ''],
};
function toggleMark(view, [left, right, nodeType]) {
  const state = view.state;
  const spec = state.changeByRange((r) => {
    let n = nodeType ? syntaxTree(state).resolveInner(r.from, 1) : null;
    while (n && (n.name !== nodeType || n.to < r.to)) n = n.parent;
    const adjacent =
      r.from >= left.length &&
      state.sliceDoc(r.from - left.length, r.from) === left &&
      state.sliceDoc(r.to, r.to + right.length) === right;
    if (n || adjacent) {
      const start = n?.firstChild?.from ?? r.from - left.length,
        end = n?.lastChild?.to ?? r.to + right.length;
      const leftSize = n?.firstChild ? n.firstChild.to - start : left.length,
        rightSize = n?.lastChild ? end - n.lastChild.from : right.length;
      const changes = state.changes([
        { from: start, to: start + leftSize },
        { from: end - rightSize, to: end },
      ]);
      return { changes, range: r.map(changes) };
    }
    return {
      changes: { from: r.from, to: r.to, insert: left + state.sliceDoc(r.from, r.to) + right },
      range: EditorSelection.range(r.anchor + left.length, r.head + left.length),
    };
  });
  view.dispatch(spec, { userEvent: 'input.format', scrollIntoView: true });
}
function formatCore(view, cmd, ctx) {
  if (marks[cmd]) {
    if (cmd === 'toggle-inline-code' && view.state.selection.main.empty) return false;
    toggleMark(view, marks[cmd]);
    return true;
  }
  const listPrefix = {
    'toggle-bulleted-list': /^[-+*]\s+/,
    'toggle-numbered-list': /^\d+[.)]\s+/,
    'toggle-task-list': /^[-+*]\s+\[[ xX]\]\s+/,
    'toggle-blockquote': /^>\s?/,
  }[cmd];
  if (listPrefix) {
    editEachLine(view, (text, i, lines) => {
      const stripped = text.trimStart(),
        indent = text.slice(0, text.length - stripped.length);
      if (lines.every((l) => listPrefix.test(l.text.trimStart())))
        return indent + stripped.replace(listPrefix, '');
      if (listPrefix.test(stripped)) return text;
      const bullet = ['-', '*', '+'].includes(ctx?.bulletMarker) ? ctx.bulletMarker : '-';
      const prefix =
        cmd === 'toggle-numbered-list'
          ? i + 1 + '. '
          : cmd === 'toggle-task-list'
            ? bullet + ' [ ] '
            : cmd === 'toggle-blockquote'
              ? '> '
              : bullet + ' ';
      return indent + prefix + stripped;
    });
    return true;
  }
  const heading = cmd.match(/^toggle-heading-(\d|bigger|smaller)$/);
  if (heading) {
    editEachLine(view, (text) => {
      const [, prefix = '', body = ''] = /^(#{1,6}\s+)?(.*)$/.exec(text),
        level = prefix.trim().length;
      let n =
        heading[1] === 'bigger'
          ? Math.max(1, level - 1)
          : heading[1] === 'smaller'
            ? Math.min(6, level + 1)
            : Number(heading[1]);
      if (heading[1] === String(level)) n = 0;
      return (n ? '#'.repeat(n) + ' ' : '') + body;
    });
    return true;
  }
  if (cmd === 'insert-horizontal-rule' || cmd === 'insert-code-block') {
    const { state } = view,
      { from, to } = state.selection.main,
      first = state.doc.lineAt(from),
      last = state.doc.lineAt(to);
    let token = syntaxTree(state).resolveInner(from, 1);
    while (
      token &&
      !(token.name === (cmd === 'insert-code-block' ? 'FencedCode' : 'HorizontalRule') && token.to >= to)
    )
      token = token.parent;
    if (token) {
      const body = token.getChild('CodeText'),
        text = body ? state.sliceDoc(body.from, body.to) : '';
      view.dispatch({
        changes: { from: token.from, to: token.to, insert: text },
        selection: EditorSelection.single(token.from, token.from + text.length),
        userEvent: 'input.format',
      });
      return true;
    }
    if (cmd === 'insert-code-block') {
      const text = state.sliceDoc(first.from, last.to);
      view.dispatch({
        changes: { from: first.from, to: last.to, insert: '```\n' + text + '\n```' },
        selection: { anchor: first.from + 3 },
        userEvent: 'input.format',
      });
      return true;
    }
    const before = state.sliceDoc(first.from, from),
      after = state.sliceDoc(to, last.to);
    const a = first.from + before.trimEnd().length,
      b = last.to - after.trimStart().length;
    const insert = (before.trim() ? '\n' : '') + '* * *' + (after.trim() ? '\n' : '');
    view.dispatch({
      changes: { from: a, to: b, insert },
      selection: { anchor: a + (before.trim() ? 1 : 0) + 5 },
      userEvent: 'input.format',
    });
    return true;
  }
  if (cmd.startsWith('insert-alert')) {
    const type = (cmd.split('-')[2] || 'NOTE').toUpperCase();
    editEachLine(view, (line, i) => (i === 0 ? '> [!' + type + ']\n' : '') + '> ' + line);
    return true;
  }
  if (cmd === 'insert-link') {
    ctx.linkDialog();
    return true;
  }
  if (cmd === 'insert-image') {
    ctx.imageDialog();
    return true;
  }
  if (cmd === 'indent' || cmd === 'unindent') return edits[cmd](view);
  return undefined;
}
function inlineLinkAt(view) {
  const { state } = view,
    p = state.selection.main.head;
  for (const side of [-1, 1]) {
    for (let node = syntaxTree(state).resolveInner(p, side); node; node = node.parent) {
      if (['URL', 'Link', 'Autolink'].includes(node.name)) {
        const dest = node.name === 'URL' ? node : node.getChild('URL');
        if (dest) return state.sliceDoc(dest.from, dest.to);
      }
    }
  }
  return null;
}
// CodeMirror's built-in panel commits on change/keyup. A paste or composition may
// already have changed its input when our capture-phase shortcut runs.
function syncSearchFields(view) {
  const panel = view.dom.querySelector('.cm-search');
  if (!panel) return;
  const current = search.getSearchQuery(view.state);
  const value = new search.SearchQuery({
    ...current,
    search: panel.querySelector('input[name=search]').value,
    replace: panel.querySelector('input[name=replace]')?.value ?? current.replace,
    regexp: panel.querySelector('input[name=re]').checked,
    caseSensitive: panel.querySelector('input[name=case]').checked,
    wholeWord: panel.querySelector('input[name=word]').checked,
  });
  if (!current.eq(value)) view.dispatch({effects: search.setSearchQuery.of(value)});
}
const handledEdits = new Set([
  'join-lines',
  'insert-line-before',
  'upcase-at-cursor',
  'downcase-at-cursor',
  'toggle-overwrite',
]);
export function runEditorKeyCommand(view, id, ctx = {}) {
  const parts = id.split(':');
  if (parts.length !== 2 || !view) return undefined;
  const [group, cmd] = parts;
  if (group === 'table-editor') return tableCommand(view, cmd);
  if (group === 'core') {
    if (['undo', 'redo', 'select-all'].includes(cmd)) return (edits[cmd] || direct[cmd])(view);
    if (view.state.readOnly) return undefined;
    return formatCore(view, cmd, ctx);
  }
  if (group !== 'editor') return undefined;
  if (['find-next','find-prev','replace-next','replace-all','toggle-regex','toggle-case-sensitive'].includes(cmd)) syncSearchFields(view);
  if (direct[cmd]) {
    if (cmd === 'go-line-up' && view.state.selection.main.from === 0 && ctx.focusTitle) {
      ctx.focusTitle();
      return true;
    }
    return direct[cmd](view);
  }
  const isSort = /^(?:reverse-)?sort-lines(?:-insensitive)?$/.test(cmd);
  if (view.state.readOnly && (edits[cmd] || handledEdits.has(cmd) || isSort)) return true;
  if (edits[cmd]) return edits[cmd](view);
  if (isSort) {
    sortLines(view, cmd);
    return true;
  }
  const { state } = view;
  switch (cmd) {
    case 'scroll-line-up':
    case 'scroll-line-down':
      view.scrollDOM.scrollBy({ top: view.defaultLineHeight * (cmd.endsWith('up') ? -1 : 1) });
      return true;
    case 'show-in-center':
      view.dispatch({ effects: EditorView.scrollIntoView(state.selection.main, { y: 'center' }) });
      return true;
    case 'split-selection-by-line': {
      const ranges = state.selection.ranges.flatMap((r) => {
        const first = state.doc.lineAt(r.from),
          last = state.doc.lineAt(r.empty ? r.to : r.to - 1);
        return Array.from({ length: last.number - first.number + 1 }, (_, i) => {
          const l = state.doc.line(first.number + i);
          return EditorSelection.range(Math.max(r.from, l.from), Math.min(r.to, l.to));
        });
      });
      view.dispatch({ selection: EditorSelection.create(ranges), userEvent: 'select' });
      return true;
    }
    case 'skip-and-select-next-occurrence': {
      const prior = state.selection.ranges;
      const skipped = prior.at(-1);
      if (!search.selectNextOccurrence(view)) return false;
      if (skipped.empty) return true;
      // CodeMirror keeps its primary range when adding a match. Sublime's skip
      // command replaces the last range in document order, retaining earlier matches.
      const remaining = view.state.selection.ranges.filter(r => !r.eq(skipped));
      const added = remaining.findIndex(r => !prior.some(old => old.eq(r)));
      if (remaining.length) view.dispatch({
        selection: EditorSelection.create(remaining,added < 0 ? remaining.length-1 : added),
        userEvent: 'select.search',
      });
      return true;
    }
    case 'find-under':
    case 'find-under-previous':
      return findUnder(view, cmd.endsWith('previous'));
    case 'toggle-overwrite':
      view.dispatch({ effects: overwrite.of(!state.field(overwriteState)) });
      return true;
    case 'insert-line-before': {
      const seen = new Set();
      const changes = state.changeByRange((r) => {
        const line = state.doc.lineAt(r.head);
        if (seen.has(line.number)) return { range: r };
        seen.add(line.number);
        const indent = line.text.match(/^\s*/)[0];
        return {
          changes: { from: line.from, insert: indent + '\n' },
          range: EditorSelection.cursor(line.from + indent.length),
        };
      });
      view.dispatch(changes, { userEvent: 'input', scrollIntoView: true });
      return true;
    }
    case 'join-lines': {
      const changes = [],
        seen = new Set();
      for (const r of state.selection.ranges) {
        const start = state.doc.lineAt(r.from).number,
          end = Math.min(state.doc.lines, Math.max(start + 1, state.doc.lineAt(r.to).number));
        for (let i = start; i < end; i++) {
          if (seen.has(i)) continue;
          seen.add(i);
          const line = state.doc.line(i),
            next = state.doc.line(i + 1);
          changes.push({ from: line.to, to: next.from + next.text.match(/^\s*/)[0].length, insert: ' ' });
        }
      }
      if (changes.length) view.dispatch({ changes, userEvent: 'input', scrollIntoView: true });
      return true;
    }
    case 'upcase-at-cursor':
    case 'downcase-at-cursor': {
      view.dispatch(
        state.changeByRange((r) => {
          const sel = r.empty ? state.wordAt(r.head) : r;
          if (!sel) return { range: r };
          const text = state.sliceDoc(sel.from, sel.to),
            next = cmd.startsWith('upcase') ? text.toUpperCase() : text.toLowerCase();
          return {
            changes: { from: sel.from, to: sel.to, insert: next },
            range: r.empty
              ? EditorSelection.cursor(Math.min(r.head, sel.from + next.length))
              : EditorSelection.range(sel.from, sel.from + next.length),
          };
        }),
        { userEvent: 'input' },
      );
      return true;
    }
    case 'open-link':
    case 'copy-link': {
      const url = inlineLinkAt(view);
      if (!url) return false;
      if (cmd === 'open-link') ctx.followLink(url);
      else ctx.copy(url);
      return true;
    }
    case 'toggle-regex':
    case 'toggle-case-sensitive': {
      const q = search.getSearchQuery(state),
        field = cmd === 'toggle-regex' ? 'regexp' : 'caseSensitive';
      view.dispatch({
        effects: search.setSearchQuery.of(new search.SearchQuery({ ...q, [field]: !q[field] })),
      });
      return true;
    }
    default:
      return undefined;
  }
}
