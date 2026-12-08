import keys from '../../shared/keybindings.cjs';
import { dispatchEditorEvent } from './events';
export const { catalog, keySymbol, names: scopeNames, normalize, keyEvent, canonicalCommand } = keys;

export function focusScopes(el) {
  const scopes = [];
  if (!(el instanceof Element)) return ['global'];
  const popup = el.closest('[data-key-scope]');
  if (popup) scopes.push(popup.dataset.keyScope);
  if (el.closest('.ed-findbar,.cm-search')) {
    const preview =
      el.closest('.fold-editor')?.dataset.mode === 'preview' ||
      !!el.closest('.ed-findbar[data-preview="true"]');
    if (el.matches('.field-replace-input, input[name=replace]')) scopes.push('replaceInput');
    else if (el.matches('input:not([type=checkbox])')) scopes.push(preview ? 'previewFind' : 'findInput');
    scopes.push(preview ? 'previewOptions' : 'searchOptions');
  } else if (el.closest('.cm-scroller')) {
    const cm = el.closest('.cm-editor');
    if (cm.classList.contains('autocomplete-active')) scopes.push('completion');
    if (cm.classList.contains('cm-nes-active')) scopes.push('suggestion');
    if (cm.classList.contains('table-editor-active')) scopes.push('table');
    if (cm.classList.contains('has-selection') || cm.querySelector('.cm-selectionBackground'))
      scopes.push('selection');
    scopes.push('text');
  } else if (el.closest('.ed-preview-scroll') && !el.matches('input:not([type=checkbox]),textarea'))
    scopes.push('preview');
  else if (el.matches('.ed-title')) scopes.push('title');
  else if (el.closest('.ed-menu-tags input')) scopes.push('tagInput');
  else if (el.closest('.ed-tag')) scopes.push('tagList');
  else if (el.closest('.ed-ai textarea,.ed-ai input')) scopes.push('ai');
  else if (el.id === 'note-search') scopes.push('filter');
  else if (el.closest('.note-scroll')) {
    if (el.closest('[data-official-template="true"]')) scopes.push('officialTemplate');
    if (el.closest('[data-templates="true"]')) scopes.push('templateList');
    scopes.push('list');
  } else if (el.closest('.rail-scroll'))
    scopes.push(el.closest('.rail-scroll').querySelector('.workspace-heading') ? 'workspace' : 'sidebar');
  if (el.matches('input,textarea,[contenteditable=true]') && !el.closest('.cm-scroller'))
    scopes.push('native');
  if (el.closest('.fold-editor')) scopes.push('document');
  scopes.push('global');
  return scopes;
}

export function sendEditorCommand(command, target, hotkey = false) {
  return Boolean(dispatchEditorEvent(command, { target, hotkey, handled: false }).handled);
}
function exactBinding(rows, sequence) {
  // unset! skips bindings at the same DOM target, then resumes in the enclosing context.
  const blocked = new Set();
  for (const row of rows) {
    if (row.sequence !== sequence) continue;
    const node = ['officialTemplate', 'templateList', 'list'].includes(row.scope)
      ? 'list'
      : ['completion', 'suggestion', 'table', 'selection', 'text'].includes(row.scope)
        ? 'text'
        : row.scope;
    if (blocked.has(node)) continue;
    if (row.command === 'unset!') {
      blocked.add(node);
      continue;
    }
    return row;
  }
}
export function installKeyRouter(get) {
  let pending = null,
    timer,
    lastRows,
    byScope;
  function clear() {
    clearTimeout(timer);
    pending = null;
  }
  function handle(e) {
    if (
      e.defaultPrevented ||
      e.isComposing ||
      e.keyCode === 229 ||
      e.target?.closest?.('[data-record-shortcut]')
    )
      return;
    const stroke = keys.keyEvent(e);
    if (!stroke) return;
    const { rows, prefs, dispatch, modal } = get();
    const target =
      e.target?.closest?.('[inert]') || (!modal && e.target?.closest?.('.modal-shade'))
        ? document.body
        : e.target;
    if (!rows) return;
    if (rows !== lastRows) {
      byScope = new Map();
      for (const r of rows)
        if (r.sequence !== r.original && r.modified) {
          if (!byScope.has(r.scope)) byScope.set(r.scope, []);
          byScope.get(r.scope).push({ ...r, command: 'abort!', sequence: r.original });
        }
      for (const r of rows) {
        if (!r.sequence || r.shadowed) continue;
        if (!byScope.has(r.scope)) byScope.set(r.scope, []);
        byScope.get(r.scope).push(r);
      }
      lastRows = rows;
      clear();
    }
    const scopes = focusScopes(target);
    for (const scope of byScope.keys())
      if (scope.startsWith('selector:')) {
        try {
          if (target.closest(scope.slice(9))) scopes.unshift(scope);
        } catch {}
      }
    const overlay = [...document.querySelectorAll('[aria-modal=true]')]
      .reverse()
      .find((el) => !el.closest('[inert]') && (!el.closest('.modal-shade') || modal));
    // Only controls inside the top dialog receive contextual shortcuts. Normal typing is native.
    if (overlay && !overlay.contains(target)) return;
    if (target.closest?.('.cm-vim-panel,.cm-panel-vim,.cm-vimMode .cm-textfield')) return;
    const vimText = prefs.vimMode && scopes.includes('text');
    const blockedScopes =
      overlay || target.closest?.('.ed-ai,.ed-menu,.ed-findbar') ? new Set(['global', 'document']) : null;
    const available = scopes.flatMap((s) => {
      const values = (byScope.get(s) || []).slice().reverse();
      if (!blockedScopes?.has(s)) return values;
      // Keep desktop window controls and the Telescope toggle available inside their dialogs.
      return s === 'global'
        ? values.filter(
            (r) =>
              r.command.startsWith('application:') ||
              r.command === 'window:close' ||
              (r.command === 'core:toggle-telescope' && scopes.includes('telescope')),
          )
        : [];
    });
    function invoke(row, event) {
      if (row.command === 'native!') return false;
      if (row.command === 'abort!') return true;
      return dispatch(row.command, event, target, row.scope);
    }
    function stop() {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    if (pending && pending.target !== target) clear();
    if (pending && stroke === 'escape') {
      clear();
      stop();
      return;
    }
    let seq = pending ? pending.seq + ' ' + stroke : stroke;
    let candidates = available.filter((r) => r.sequence === seq || r.sequence.startsWith(seq + ' '));
    if (pending && !candidates.length) {
      const fallback = pending.fallback;
      clear();
      fallback?.();
      seq = stroke;
      candidates = available.filter((r) => r.sequence === seq || r.sequence.startsWith(seq + ' '));
    }
    const exact = exactBinding(candidates, seq),
      partial = candidates.some((r) => r.sequence.startsWith(seq + ' '));
    // In Vim, modal editing (including Ctrl motions and Insert-mode completion) has first use of keys.
    if (
      vimText &&
      !e.metaKey &&
      !e.altKey &&
      !['completion', 'suggestion'].includes(exact?.scope) &&
      exact?.command !== 'editor:edit-with-ai' &&
      !pending
    )
      return;
    if (!exact && !partial) return;
    if (partial) {
      if (e.repeat && pending) return stop();
      clear();
      pending = { target, seq, fallback: exact ? () => invoke(exact, e) : null };
      timer = setTimeout(() => {
        const f = pending?.fallback;
        clear();
        if (document.activeElement === target && target.isConnected) f?.();
      }, 1000);
      stop();
      return;
    }
    clear();
    if (invoke(exact, e)) stop();
  }
  window.addEventListener('keydown', handle, true);
  window.addEventListener('blur', clear);
  return () => {
    clear();
    window.removeEventListener('keydown', handle, true);
    window.removeEventListener('blur', clear);
  };
}
