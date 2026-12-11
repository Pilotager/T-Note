'use strict';

const keymap = require('../../shared/keybindings.cjs');

const roleLabels = {
  about: 'About T-Note',
  services: 'Services',
  hide: 'Hide T-Note',
  hideOthers: 'Hide Others',
  unhide: 'Show All',
  quit: 'Quit T-Note',
  close: 'Close',
  undo: 'Undo',
  redo: 'Redo',
  cut: 'Cut',
  copy: 'Copy',
  paste: 'Paste',
  selectAll: 'Select All',
  resetZoom: 'Actual Size',
  zoomIn: 'Zoom In',
  zoomOut: 'Zoom Out',
  togglefullscreen: 'Toggle Full Screen',
  minimize: 'Minimize',
  zoom: 'Zoom',
  front: 'Bring All to Front',
  help: 'Help',
};

const menuIds = {
  newNote: ['core:new-note', 'global'],
  newNoteWindow: ['core:new-note-in-separate-window', 'global'],
  preferences: ['application:open-preferences', 'global'],
  duplicate: ['core:duplicate-note', 'list'],
  trash: ['core:delete-note', 'list'],
  print: ['export-print:print', 'global'],
  find: ['editor:find', 'text'],
  globalSearch: ['core:find-global', 'global'],
  filter: ['core:find', 'global'],
  copyLink: ['core:copy-note-link', 'list'],
  bold: ['core:strong', 'global'],
  italic: ['core:emphasize', 'global'],
  task: ['core:toggle-task-list', 'global'],
  ai: ['editor:edit-with-ai', 'text'],
  suggest: ['editor:trigger-nes', 'text'],
  togglePreview: ['view:toggle-preview', 'global'],
  toggleSplit: ['view:toggle-side-by-side', 'global'],
  focus: ['view:toggle-distraction-free', 'global'],
  sidebar: ['view:toggle-sidebar', 'global'],
  telescope: ['core:toggle-telescope', 'global'],
  back: ['core:navigate-back', 'global'],
  forward: ['core:navigate-forward', 'global'],
  actions: ['core:show-editor-action-menu', 'global'],
};

function translateMenu(items, tr) {
  return items.map((item) => {
    const next = { ...item };
    if (item.label || roleLabels[item.role]) next.label = tr(item.label || roleLabels[item.role]);
    if (Array.isArray(item.submenu)) next.submenu = translateMenu(item.submenu, tr);
    return next;
  });
}

function installNativeMenu({ app, Menu, prefs, userKeymap, tr, sendAction, createWindow }) {
  const rows = keymap.catalog({ ...prefs, userKeymap });
  const shortcut = (id, scope) => keymap.accelerator(keymap.commandBinding(rows, id, scope)?.sequence);
  const it = (label, name, defaultAccel, payload) => ({
    label,
    accelerator: menuIds[name] ? shortcut(...menuIds[name]) : defaultAccel,
    click: () => sendAction(name, payload),
  });
  const cmd = (label, commandId, scope = 'global', fallbackAccel) => ({
    label,
    accelerator: shortcut(commandId, scope) || fallbackAccel,
    click: () => sendAction('workspace-command', { command: commandId }),
  });
  const sep = { type: 'separator' };

  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      translateMenu(
        [
          {
            label: 'T-Note',
            submenu: [
              { role: 'about' },
              sep,
              it('Preferences…', 'preferences', 'Command+,'),
              {
                label: 'Developer',
                submenu: [
                  cmd('Reload', 'window:reload', 'global'),
                  cmd('Toggle Developer Tools', 'window:toggle-dev-tools', 'global'),
                ],
              },
              sep,
              { role: 'services' },
              sep,
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              sep,
              { role: 'quit' },
            ],
          },
          {
            label: 'File',
            submenu: [
              it('New Note', 'newNote', 'Mod+N'),
              {
                label: 'New Note in Separate Window',
                accelerator: shortcut('core:new-note-in-separate-window', 'global'),
                click: () => createWindow('newNote'),
              },
              {
                label: 'New Window',
                accelerator: shortcut('window:new-workspace-window', 'global'),
                click: () => createWindow(),
              },
              it('New Notebook…', 'newBook'),
              sep,
              cmd('Move to Notebook…', 'core:move-to-notebook', 'global'),
              it('Duplicate Note', 'duplicate', 'Command+D'),
              it('Move to Trash', 'trash', 'Command+Backspace'),
              cmd('Empty Trash…', 'core:empty-trash', 'global'),
              sep,
              cmd('Save', 'core:save-note', 'global'),
              cmd('Synchronize Notes', 'application:sync-db', 'global'),
              sep,
              {
                label: 'Import',
                submenu: [
                  it('Markdown or HTML Files…', 'importFiles'),
                  it('HTML Files…', 'importHtml'),
                  it('Folder…', 'importFolder'),
                  it('JSON Backup Folder…', 'importJsonBackup'),
                ],
              },
              {
                label: 'Export',
                submenu: [
                  it('Selected Note(s)…', 'export'),
                  it('Current Notebook…', 'exportBook'),
                  it('All Notes…', 'exportAll'),
                  it('Save Note as PDF…', 'pdf'),
                ],
              },
              it('Print Note…', 'print', 'Command+Shift+P'),
              sep,
              it('Back Up Library…', 'backup'),
              it('Restore Library…', 'restoreBackup'),
              sep,
              { role: 'close' },
            ],
          },
          {
            label: 'Edit',
            submenu: [
              { role: 'undo' },
              { role: 'redo' },
              sep,
              { role: 'cut' },
              { role: 'copy' },
              { role: 'paste' },
              it('Paste as Plain Text', 'pastePlain', 'Command+Alt+Shift+V'),
              { role: 'selectAll' },
              sep,
              it('New Note from Selection', 'extractSelection'),
              sep,
              it('Find in Note…', 'find', 'Command+F'),
              cmd('Find Next', 'editor:find-next', 'global'),
              cmd('Find Previous', 'editor:find-prev', 'global'),
              cmd('Replace…', 'editor:replace', 'global'),
              sep,
              it('Filter Notes…', 'filter', 'Command+Shift+F'),
              it('Search All Notes…', 'globalSearch', 'Command+Alt+Shift+F'),
              sep,
              it('Revision History…', 'history'),
              it('Copy Note Link', 'copyLink'),
              it('Copy Note Reference for AI', 'copyAIReference'),
              cmd('Copy Note URI', 'core:copy-note-uri', 'list'),
              it('Manage Tags…', 'manageTags'),
            ],
          },
          {
            label: 'Format',
            submenu: [
              cmd('Toggle Bulleted List', 'core:toggle-bulleted-list', 'global'),
              cmd('Toggle Numbered List', 'core:toggle-numbered-list', 'global'),
              cmd('Toggle Task List', 'core:toggle-task-list', 'global'),
              cmd('Toggle Blockquote', 'core:toggle-blockquote', 'global'),
              sep,
              cmd('Bold', 'core:strong', 'global'),
              cmd('Italic', 'core:emphasize', 'global'),
              cmd('Strikethrough', 'core:strikethrough', 'global'),
              cmd('Inline Code', 'core:toggle-inline-code', 'text'),
              cmd('Highlight Text', 'core:toggle-inline-mark-tag', 'global'),
              sep,
              cmd('Toggle Heading 1', 'core:toggle-heading-1', 'global'),
              cmd('Toggle Heading 2', 'core:toggle-heading-2', 'global'),
              cmd('Toggle Heading 3', 'core:toggle-heading-3', 'global'),
              cmd('Toggle Heading 4', 'core:toggle-heading-4', 'global'),
              cmd('Bigger Heading', 'core:toggle-heading-bigger', 'global'),
              cmd('Smaller Heading', 'core:toggle-heading-smaller', 'global'),
              sep,
              cmd('Insert Horizontal Rule', 'core:insert-horizontal-rule', 'global'),
              cmd('Insert Link…', 'core:insert-link', 'global'),
              cmd('Insert Code Block', 'core:insert-code-block', 'global'),
              cmd('Insert Image…', 'core:insert-image', 'global'),
              it('Insert Table', 'table'),
              {
                label: 'Insert Alert',
                submenu: [
                  cmd('Insert Alert Note', 'core:insert-alert-note', 'global'),
                  cmd('Insert Alert Tip', 'core:insert-alert-tip', 'global'),
                  cmd('Insert Alert Important', 'core:insert-alert-important', 'global'),
                  cmd('Insert Alert Warning', 'core:insert-alert-warning', 'global'),
                  cmd('Insert Alert Caution', 'core:insert-alert-caution', 'global'),
                ],
              },
              sep,
              {
                label: 'Note Status',
                submenu: [
                  cmd('No Status', 'editor:change-note-status-none', 'global'),
                  cmd('Active', 'editor:change-note-status-active', 'global'),
                  cmd('On Hold', 'editor:change-note-status-onhold', 'global'),
                  cmd('Completed', 'editor:change-note-status-completed', 'global'),
                  cmd('Dropped', 'editor:change-note-status-dropped', 'global'),
                ],
              },
              sep,
              it('Edit with AI…', 'ai', 'Control+Return'),
              it('Suggest Next Edit', 'suggest', 'Alt+\\'),
            ],
          },
          {
            label: 'View',
            submenu: [
              it('Distraction Free Mode', 'focus', 'Mod+Shift+D'),
              it('Toggle Sidebar', 'sidebar', 'Command+/'),
              it('Editor Actions…', 'actions', 'Command+J'),
              it('Table of Contents…', 'outline'),
              sep,
              {
                label: 'Sort Notes',
                submenu: [
                  cmd('Sort By Title: A → Z', 'view:sort-by-title-in-asc', 'global'),
                  cmd('Sort By Title: Z → A', 'view:sort-by-title-in-desc', 'global'),
                  cmd('Sort By Date Created: New → Old', 'view:sort-by-date-created-in-desc', 'global'),
                  cmd('Sort By Date Created: Old → New', 'view:sort-by-date-created-in-asc', 'global'),
                  cmd('Sort By Date Updated: New → Old', 'view:sort-by-date-updated-in-desc', 'global'),
                  cmd('Sort By Date Updated: Old → New', 'view:sort-by-date-updated-in-asc', 'global'),
                ],
              },
              sep,
              it('Toggle Preview', 'togglePreview', 'Mod+E'),
              it('Toggle Side by Side', 'toggleSplit', 'Mod+P'),
              sep,
              cmd('Actual Size', 'window:reset-font-size', 'global'),
              cmd('Zoom In', 'window:increase-font-size', 'global'),
              cmd('Zoom Out', 'window:decrease-font-size', 'global'),
              sep,
              cmd('Toggle Line Numbers', 'editor:toggle-line-numbers', 'global'),
              cmd('Toggle Line Wrapping', 'editor:toggle-line-wrapping', 'global'),
              cmd('Toggle Readable Line Length', 'editor:toggle-readable-line-length', 'global'),
              sep,
              { role: 'togglefullscreen' },
            ],
          },
          {
            label: 'Navigate',
            submenu: [
              it('Back', 'back', 'Command+Left'),
              it('Forward', 'forward', 'Command+Right'),
              sep,
              cmd('Open Next Note', 'core:open-next-note', 'global'),
              cmd('Open Previous Note', 'core:open-prev-note', 'global'),
              sep,
              cmd('Select Next Item on Sidebar', 'core:sidebar-select-next-item', 'global'),
              cmd('Select Previous Item on Sidebar', 'core:sidebar-select-prev-item', 'global'),
              cmd('Focus Note List', 'core:focus-note-list-bar', 'global'),
              sep,
              it('Toggle Telescope…', 'telescope', 'Mod+K'),
              cmd('Run Command…', 'core:telescope-commands', 'global'),
              cmd('Go to Notebook/Workspace…', 'core:telescope-notebooks', 'global'),
              cmd('Search Tags…', 'core:telescope-tags', 'global'),
            ],
          },
          { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, sep, { role: 'front' }] },
          {
            role: 'help',
            submenu: [
              it('Getting Started…', 'gettingStarted'),
              it('Open Web Clipper Folder…', 'openClipper'),
              it('Open Data Folder…', 'openData'),
              it('Activity Stats…', 'stats'),
            ],
          },
        ],
        tr,
      ),
    ),
  );
  app.dock?.setMenu(Menu.buildFromTemplate([{ label: tr('New Note'), click: () => sendAction('newNote') }]));
}

module.exports = { installNativeMenu };
