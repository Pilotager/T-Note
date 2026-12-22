import { dispatchEditorEvent } from '../../lib/events';
import { focusScopes, keySymbol } from '../../lib/key-router';
import { getPluginRuntimeCommands } from '../../lib/plugin-runtime';
import { flattenBookTree } from '../../lib/notebooks';
import { shellActions } from '../../lib/workspace-commands';
import { commandCatalog } from './layout';

export function scanNoteOutline(body = '') {
  const lines = String(body || '').split(/\r?\n/);
  const outline = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const fence = raw.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      const ch = fence[1][0];
      const len = fence[1].length;
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
        fenceLen = len;
      } else if (ch === fenceChar && len >= fenceLen && /^\s*(`{3,}|~{3,})\s*$/.test(raw)) {
        inFence = false;
      }
      continue;
    }
    if (inFence) continue;
    const heading = raw.match(/^\s*(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      outline.push({ line: i + 1, level: heading[1].length, label: heading[2].trim(), task: false });
      continue;
    }
    const task = raw.match(/^\s*(?:[-+*]|\d+[.)])\s+\[([ xX])\]\s+(.+)$/);
    if (task) {
      outline.push({
        line: i + 1,
        level: 0,
        label: (task[1].toLowerCase() === 'x' ? '☑ ' : '☐ ') + task[2].trim(),
        task: true,
      });
    }
  }
  return outline;
}

export function buildTelescopeModal({
  source,
  projectBooks,
  openNoteInTab,
  db,
  note,
  target,
  plugins,
  keyRows,
  shortcutState,
  bulk,
  prefs,
  openNotebook,
  reveal,
  choose,
  setQuery,
  act,
}) {
  const origin = document.activeElement;
  const contexts = focusScopes(origin);
  const bound = new Map();
  for (const row of keyRows) {
    if (
      !row.sequence ||
      row.shadowed ||
      !contexts.includes(row.scope) ||
      row.source === 'native' ||
      row.command.endsWith('!')
    )
      continue;
    if (!bound.has(row.command) || row.scope !== 'global') bound.set(row.command, row);
  }

  const flattenedBooks = flattenBookTree(db.books);
  const bookPathById = new Map(flattenedBooks.map(({ book, path }) => [book.id, path]));
  const boundByAction = new Map();
  for (const row of bound.values()) {
    const actionKey = shellActions[row.command];
    if (actionKey && !boundByAction.has(actionKey)) boundByAction.set(actionKey, row);
  }
  const catalogKeys = new Set(commandCatalog.map(([key]) => key));

  const items = [
    ...db.notes
      .filter((n) => !n.trashed)
      .map((n) => ({
        key: 'note-' + n.id,
        noteId: n.id,
        bookId: n.bookId,
        label: n.title || 'Untitled',
        labelKey: n.title ? undefined : 'Untitled',
        detail: bookPathById.get(n.bookId) || '',
        status: n.status,
        source: 'n',
      })),
    ...commandCatalog.map(([key, label, shortcut]) => {
      const mapped = boundByAction.get(key);
      return {
        key,
        label,
        labelKey: label,
        detail: mapped ? keySymbol(mapped.sequence) : shortcut || 'Command',
        detailKey: !mapped && !shortcut ? 'Command' : undefined,
        source: '>',
      };
    }),
    ...[...bound.values()]
      .filter((row) => !catalogKeys.has(shellActions[row.command]))
      .map((row) => ({
        key: 'binding-' + row.command,
        commandId: row.command,
        label: row.command,
        detail: keySymbol(row.sequence),
        source: '>',
      })),
    ...flattenedBooks.map(({ book, path }) => ({
      key: book.id,
      label: path,
      source: 'b',
      detail: 'Notebook',
      detailKey: 'Notebook',
    })),
    ...db.tags.map((t) => ({ key: t.id, label: t.name, source: 't', detail: 'Tag', detailKey: 'Tag' })),
    ...(note ? scanNoteOutline(note.body) : []).map((h) => ({
      key: 'outline-' + h.line,
      label: h.label,
      detail: h.task ? 'Task' : 'Heading',
      detailKey: h.task ? 'Task' : 'Heading',
      source: '#',
      anchor: 'L' + h.line,
    })),
    ...[
      ['kanagawa', 'Kanagawa Wave'],
      ['light', 'Default Light'],
      ['dark', 'Default Dark'],
      ['system', 'Follow macOS'],
      ...plugins.filter((p) => p.kind === 'theme' && p.enabled).map((p) => [p.id, p.name]),
    ].map(([id, label]) => ({
      key: 'theme-' + id,
      label,
      labelKey: plugins.some((p) => p.id === id) ? undefined : label,
      source: 'h',
      detail: 'Theme',
      detailKey: 'Theme',
      theme: id,
    })),
    ...plugins
      .filter((p) => p.enabled)
      .flatMap((p) =>
        (p.commands || []).map((c) => ({
          key: p.id + c.id,
          label: c.title,
          detail: p.name,
          source: '>',
          insert: c.insert,
        })),
      ),
    ...getPluginRuntimeCommands().map((c) => ({
      key: 'runtime-' + c.id,
      label: c.title,
      detail: c.pluginName,
      source: '>',
      run: c.run,
    })),
  ];

  return {
    kind: 'picker',
    title: 'Telescope',
    items,
    projectBooks,
    initial:
      source === 'commands'
        ? '> '
        : source === 'books'
          ? 'b '
          : source === 'tags'
            ? 't '
            : source === 'toc'
              ? '# '
              : source === 'notes'
                ? 'n '
                : '',
    fn: (item, e) => {
      if (item.noteId) {
        const anchor = item.line ? 'L' + item.line : undefined;
        if (e?.metaKey || e?.ctrlKey) return openNoteInTab(item.noteId, undefined, anchor);
        if (item.source === 'd') return act('openDecision', { id: item.noteId, line: item.line });
        return reveal?.(item.noteId, anchor);
      }
      if (item.commandId) {
        requestAnimationFrame(() => {
          if (origin?.isConnected) origin.focus({ preventScroll: true });
          shortcutState.current.dispatch(
            item.commandId,
            null,
            origin?.isConnected ? origin : document.body,
            null,
          );
        });
        return;
      }
      if (item.run) return item.run({ note, db, act });
      if (item.insert !== undefined) return dispatchEditorEvent('apply-text', { text: item.insert });
      if (item.source === '#') return dispatchEditorEvent('go-to', { anchor: item.anchor });
      if (item.source === 'h') return prefs({ theme: item.theme });
      if (item.source === 'b') {
        if (e?.shiftKey && target) return bulk({ bookId: item.key });
        return e?.metaKey || e?.ctrlKey ? openNotebook(item.key) : choose('book:' + item.key);
      }
      if (item.source === 't') {
        if (e?.shiftKey && target) return bulk({ addTagIds: [item.key] });
        if (e?.metaKey || e?.ctrlKey) {
          const tag = db.tags.find((t) => t.id === item.key);
          if (tag)
            setQuery((q) => (q + ' tag:"' + tag.name.replace(/["\\]/g, (ch) => '\\' + ch) + '"').trim());
          return;
        }
        return choose('tag:' + item.key);
      }
      return act(item.key);
    },
  };
}
