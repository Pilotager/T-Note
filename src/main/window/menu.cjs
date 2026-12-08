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
  templates: ['core:choose-template', 'document'],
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
              it('Choose a Template…', 'templates', 'Command+T'),
              sep,
              it('Duplicate Note', 'duplicate', 'Command+D'),
              it('Move to Trash', 'trash', 'Command+Backspace'),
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
              it('Search All Notes…', 'globalSearch', 'Command+Alt+Shift+F'),
              it('Filter Notes…', 'filter', 'Command+Shift+F'),
              sep,
              it('Revision History…', 'history'),
              it('Copy Note Link', 'copyLink'),
              it('Manage Tags…', 'manageTags'),
            ],
          },
          {
            label: 'Format',
            submenu: [
              it('Bold', 'bold', 'Command+B'),
              it('Italic', 'italic', 'Command+I'),
              it('Inline Code', 'code'),
              it('Insert Table', 'table'),
              it('Task List', 'task'),
              it('Insert Note Link…', 'insert-link'),
              it('Insert Image…', 'insert-image'),
              sep,
              it('Edit with AI…', 'ai', 'Control+Return'),
              it('Suggest Next Edit', 'suggest', 'Alt+\\'),
            ],
          },
          {
            label: 'View',
            submenu: [
              it('Toggle Preview', 'togglePreview', 'Mod+E'),
              it('Toggle Side by Side', 'toggleSplit', 'Mod+P'),
              it('Distraction Free Mode', 'focus', 'Mod+Shift+D'),
              it('Toggle Sidebar', 'sidebar', 'Command+/'),
              it('Table of Contents…', 'outline'),
              sep,
              { role: 'resetZoom' },
              { role: 'zoomIn' },
              { role: 'zoomOut' },
              sep,
              { role: 'togglefullscreen' },
            ],
          },
          {
            label: 'Navigate',
            submenu: [
              it('Toggle Telescope…', 'telescope', 'Mod+K'),
              it('Back', 'back', 'Command+Left'),
              it('Forward', 'forward', 'Command+Right'),
              it('Editor Actions…', 'actions', 'Command+J'),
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
