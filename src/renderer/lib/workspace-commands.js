import { fold } from './bridge';
import { dispatchControlCommand } from './events';
import { canonicalCommand, sendEditorCommand } from './key-router';
export const shellActions = {
  'core:daily-note': 'daily',
  'core:task-center': 'tasks',
  'core:reopen-tab': 'reopenTab',
  'core:pin-tab': 'pinTab',
  'core:tab-next': 'nextTab',
  'core:tab-previous': 'previousTab',
  'core:new-note': 'newNote',
  'core:new-notebook': 'newBook',
  'core:new-note-from-selection': 'extractSelection',
  'core:duplicate-note': 'duplicate',
  'core:pin-note-to-top': 'pin',
  'core:delete-note': 'trash',
  'core:empty-trash': 'emptyTrash',
  'core:copy-note-link': 'copyLink',
  'core:copy-note-uri': 'copyURI',
  'core:copy-note-id': 'copyNoteId',
  'core:move-to-notebook': 'move',
  'core:toggle-telescope': 'telescope',
  'core:show-telescope': 'telescope',
  'core:close-telescope': 'dismissModal',
  'core:show-editor-action-menu': 'actions',
  'core:show-note-revisions': 'history',
  'core:show-get-started': 'gettingStarted',
  'core:navigate-back': 'back',
  'core:navigate-forward': 'forward',
  'view:toggle-preview': 'togglePreview',
  'view:toggle-side-by-side': 'toggleSplit',
  'view:toggle-sidebar': 'sidebar',
  'view:toggle-inspector': 'inspector',
  'view:toggle-distraction-free': 'focus',
  'core:find-global': 'globalSearch',
  'core:find': 'currentSearch',
  'core:find-focus': 'currentSearch',
  'core:open-next-note': 'nextNote',
  'core:open-prev-note': 'prevNote',
  'core:open-first-note': 'firstNote',
  'core:open-note-in-separate-window': 'newWindow',
  'application:open-preferences': 'preferences',
  'application:sync-db': 'syncNow',
  'export-print:print': 'print',
  'export:print': 'print',
  'export:print-to-pdf': 'pdf',
  'core:save-note': 'save',
  'core:toggle-note-pin': 'pin',
  'core:telescope-toc': 'outline',
  'telescope-toc:show': 'outline',
};
const systemCommands = new Set([
  'application:quit',
  'application:hide',
  'application:hide-other-applications',
  'application:unhide-all-applications',
  'application:bring-all-windows-to-front',
  'application:minimize',
  'application:zoom',
  'window:close',
  'window:toggle-full-screen',
  'window:reload',
  'window:toggle-dev-tools',
  'window:increase-font-size',
  'window:decrease-font-size',
  'window:reset-font-size',
  'window:new-workspace-window',
  'core:new-note-in-separate-window',
  'core:undo',
  'core:redo',
  'core:cut',
  'core:copy',
  'core:paste',
  'core:paste-as-plain-text',
  'core:select-all',
]);
const sortCommands = {
  'view:sort-by-title-in-asc': { field: 'title', desc: false },
  'view:sort-by-title-in-desc': { field: 'title', desc: true },
  'view:sort-by-date-created-in-asc': { field: 'createdAt', desc: false },
  'view:sort-by-date-created-in-desc': { field: 'createdAt', desc: true },
  'view:sort-by-date-updated-in-asc': { field: 'updatedAt', desc: false },
  'view:sort-by-date-updated-in-desc': { field: 'updatedAt', desc: true },
};
const viewModeCommands = {
  'view:show-editor': 'edit',
  'view:show-preview': 'preview',
  'view:show-side-by-side': 'split',
};
const telescopeSources = {
  'core:telescope-commands': 'commands',
  'core:telescope-notebooks': 'books',
  'core:telescope-tags': 'tags',
};
const editorAliases = {
  'editor:title:focus': 'editor:focus-title',
  'editor:toggle-task-list': 'core:toggle-task-list',
  'editor:insert-link': 'core:insert-link',
  'editor:insert-images': 'core:insert-image',
};
export function dispatchWorkspaceKey(command, event, target, scope, ctx) {
  command = canonicalCommand(command);
  const { action, activeId, scopeId, workspace, selectAll, bookParent, setWorkspace, closeSearch, notify } =
    ctx;
  function system() {
    void fold.system('keyCommand', { command }).catch((e) => notify(e.message));
    return true;
  }
  const inputEvent = { command, event, handled: false };
  if (dispatchControlCommand(target, inputEvent)) return true;
  if (command === 'native!') return false;
  if (command === 'core:do-nothing') return true;
  if (command === 'core:toggle-telescope' && ctx.telescope) {
    action('dismissModal');
    return true;
  }
  if (telescopeSources[command]) {
    action('telescope', { source: telescopeSources[command] });
    return true;
  }
  if (sortCommands[command]) {
    action('sortNotes', sortCommands[command]);
    return true;
  }
  if (viewModeCommands[command]) {
    action('setMode', { mode: viewModeCommands[command] });
    return true;
  }
  if (command === 'core:note-list-show-all-notes') {
    action('showScope', { scope: 'all' });
    return true;
  }
  if (command === 'core:note-list-show-notes-in-trash') {
    action('showScope', { scope: 'trash' });
    return true;
  }
  if (command === 'core:select-all' && target?.closest('.note-scroll')) {
    selectAll();
    return true;
  }
  if (command === 'core:focus-note-list-bar') {
    action('focusList');
    return true;
  }
  if (command.startsWith('core:sidebar-')) {
    const items = [...document.querySelectorAll('.rail-scroll .railitem[data-scope]')],
      item = target?.closest('.railitem') || items.find((b) => b.dataset.scope === scopeId) || items[0];
    if (!item) {
      action('focusSidebar');
      return true;
    }
    const index = items.indexOf(item);
    if (command === 'core:sidebar-focus') {
      item.focus();
      return true;
    }
    if (command === 'core:sidebar-workspace-go-up') {
      if (workspace) setWorkspace(bookParent || null);
      return true;
    }
    if (command === 'core:sidebar-select-prev-item' || command === 'core:sidebar-select-next-item') {
      const next = items[index + (command.endsWith('prev-item') ? -1 : 1)];
      if (next) {
        next.click();
        next.focus();
        next.scrollIntoView({ block: 'nearest' });
      }
      return true;
    }
    if (
      command === 'core:sidebar-disclose-item' ||
      command === 'core:sidebar-collapse-item' ||
      command === 'core:sidebar-expand-item'
    ) {
      const key = item.dataset.scope,
        disclosure = item.parentElement.querySelector('.disclose');
      if (command === 'core:sidebar-disclose-item') {
        if (key?.startsWith('book:')) action('workspace', { id: key.slice(5) });
        else item.click();
      } else if (
        disclosure &&
        disclosure.getAttribute('aria-expanded') !== String(command === 'core:sidebar-expand-item')
      )
        disclosure.click();
      return true;
    }
  }
  if (command === 'core:find-clear') {
    closeSearch();
    return true;
  }
  if (command.startsWith('editor:change-note-status-')) {
    const key = command.split('status-')[1];
    action('changeStatus', { status: key === 'onhold' ? 'onHold' : key });
    return true;
  }
  const options = {
    'editor:toggle-line-numbers': 'showLineNumbers',
    'editor:toggle-line-wrapping': 'wrapLines',
    'editor:toggle-readable-line-length': 'readableLineLength',
    'editor:toggle-limit-max-width': 'readableLineLength',
  };
  if (options[command]) {
    action('toggleEditorOption', { key: options[command] });
    return true;
  }
  if (editorAliases[command]) command = editorAliases[command];
  if (shellActions[command]) {
    action(command === 'core:delete-note' && scopeId === 'trash' ? 'erase' : shellActions[command], {
      focusList: !!target?.closest('.note-scroll'),
      hotkey: true,
    });
    return true;
  }
  if (sendEditorCommand(command, target, !!event)) return true;
  if (systemCommands.has(command)) return system();
  return false;
}
