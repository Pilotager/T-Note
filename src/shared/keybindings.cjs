const tables = require('./data/mac-keymap.json');

function canonicalCommand(command) {
  return /^window:new-[a-z]+-window$/.test(command) ? 'window:new-workspace-window' : command;
}

// Selectors and keystrokes are interoperability data from the macOS distribution.
const scopes = {
  body: 'global',
  '.platform-darwin': 'global',
  'body.platform-darwin': 'global',
  'body .native-key-bindings': 'native',
  '.editor-title-bar-input input': 'title',
  '.editor-layout': 'document',
  '.cm-editor .cm-scroller': 'text',
  '.cm-editor.autocomplete-active .cm-scroller': 'completion',
  '.cm-editor.cm-nes-active .cm-scroller': 'suggestion',
  '.cm-editor.table-editor-active .cm-scroller': 'table',
  '.mde-search-bar': 'searchOptions',
  '.mde-search-bar .field-find-input': 'findInput',
  '.mde-search-bar .field-replace-input': 'replaceInput',
  '.preview-find-bar': 'previewOptions',
  '.preview-find-bar .field-find-input': 'previewFind',
  '.mde-preview': 'preview',
  '.mde-preview-container': 'preview',
  '.sidebar-menu': 'sidebar',
  '.sidebar-workspace-menu': 'workspace',
  '.note-list-bar': 'list',
  '.query-context-mode-template .note-list-bar': 'templateList',
  '.note-list-bar:has(.note-list-item-view.is-official-template.focused)': 'officialTemplate',
  '.note-list-search-bar input': 'filter',
  '.editor-template-picker input': 'templatePicker',
  '.notebook-list-bar input': 'notebookPicker',
  '.telescope-bar input': 'telescope',
  '.editor-ai-inline-prompt-input textarea': 'ai',
  '.note-tags-bar-input .ui.input > input': 'tagInput',
  '.note-tags-bar-item-list': 'tagList',
  '.platform-darwin .cm-editor .cm-scroller': 'text',
  '.platform-darwin .mde.has-selection .cm-editor .cm-scroller': 'selection',
};
const names = {
  global: 'Workspace',
  native: 'Native text fields',
  title: 'Note title',
  document: 'Note workspace',
  text: 'Markdown editor',
  selection: 'Editor selection',
  completion: 'Completion menu',
  suggestion: 'Inline suggestion',
  table: 'Markdown table',
  searchOptions: 'Editor search bar',
  findInput: 'Find field',
  replaceInput: 'Replace field',
  previewOptions: 'Preview search bar',
  previewFind: 'Find in preview',
  preview: 'Preview',
  sidebar: 'Sidebar',
  workspace: 'Notebook workspace',
  list: 'Note list',
  templateList: 'Template list',
  officialTemplate: 'Official templates',
  filter: 'Note list search',
  templatePicker: 'Template picker',
  notebookPicker: 'Notebook picker',
  telescope: 'Telescope',
  ai: 'Inline AI prompt',
  tagInput: 'Tag input',
  tagList: 'Selected tags',
};
const legacy = {
  'core:new-note': 'new-note',
  'core:toggle-telescope': 'telescope',
  'view:toggle-preview': 'toggle-preview',
  'view:toggle-side-by-side': 'toggle-split',
  'view:toggle-distraction-free': 'focus-mode',
};
const aliases = {
  command: 'cmd',
  meta: 'cmd',
  mod: 'cmd',
  commandorcontrol: 'cmd',
  option: 'alt',
  control: 'ctrl',
  shift: 'shift',
  alt: 'alt',
  ctrl: 'ctrl',
  cmd: 'cmd',
};
const keys = {
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  return: 'enter',
  esc: 'escape',
  spacebar: 'space',
  del: 'delete',
  plus: '+',
  minus: '-',
};
const modOrder = ['ctrl', 'alt', 'shift', 'cmd'];
function normalizeStroke(stroke) {
  let rest = String(stroke),
    mods = new Set();
  for (;;) {
    const match = rest.match(/^([a-z]+)[+-]/i);
    if (!match || !aliases[match[1].toLowerCase()]) break;
    mods.add(aliases[match[1].toLowerCase()]);
    rest = rest.slice(match[0].length);
  }
  if (!rest) return '';
  // The bundled keymap uses uppercase letters for shifted characters. Older T-Note prefs display keys as Mod+N.
  if (/^[A-Z]$/.test(rest) && !/^\w+\+/.test(stroke)) mods.add('shift');
  const key = keys[rest.toLowerCase()] || rest.toLowerCase();
  return [...modOrder.filter((m) => mods.has(m)), key].join('-');
}
function normalize(sequence) {
  return String(sequence || '')
    .trim()
    .split(/\s+/)
    .map(normalizeStroke)
    .join(' ');
}
function keySymbol(sequence) {
  const words = {
    cmd: '⌘',
    ctrl: '⌃',
    alt: '⌥',
    shift: '⇧',
    up: '↑',
    down: '↓',
    left: '←',
    right: '→',
    enter: '↩',
    tab: '⇥',
    backspace: '⌫',
    escape: 'Esc',
    delete: '⌦',
    space: 'Space',
  };
  return normalize(sequence)
    .split(' ')
    .map((s) => {
      let out = '',
        key = s;
      for (const m of modOrder)
        if (key.startsWith(m + '-')) {
          out += words[m];
          key = key.slice(m.length + 1);
        }
      return out + (words[key] ?? (key.length === 1 ? key.toUpperCase() : key));
    })
    .join(' ');
}
function accelerator(sequence) {
  if (!sequence || sequence.includes(' ')) return undefined;
  let rest = normalize(sequence);
  const mods = [];
  for (const m of modOrder)
    if (rest.startsWith(m + '-')) {
      mods.push({ cmd: 'Command', ctrl: 'Control', shift: 'Shift', alt: 'Alt' }[m]);
      rest = rest.slice(m.length + 1);
    }
  if (!mods.length) return undefined;
  return [
    ...mods,
    {
      '+': 'Plus',
      enter: 'Return',
      escape: 'Escape',
      backspace: 'Backspace',
      up: 'Up',
      down: 'Down',
      left: 'Left',
      right: 'Right',
      tab: 'Tab',
      space: 'Space',
    }[rest] ?? rest.toUpperCase(),
  ].join('+');
}
const rowsAll = Object.entries(tables).flatMap(([source, table]) =>
  Object.entries(table).flatMap(([selector, pairs]) =>
    Object.entries(pairs).map(([original, command]) => ({
      id: [source, selector, original].join('|'),
      scope: scopes[selector],
      source,
      selector,
      command,
      original: normalize(original),
    })),
  ),
);
function catalog(prefs = {}) {
  const user = Object.entries(prefs.userKeymap || {}).flatMap(([selector, pairs]) =>
    Object.entries(pairs).map(([original, command]) => ({
      id: ['user', selector, original].join('|'),
      selector,
      scope: selector === 'global' ? 'system' : scopes[selector] || 'selector:' + selector,
      source: 'user',
      command: canonicalCommand(command),
      original: normalize(original),
    })),
  );
  const all = [...rowsAll, ...user]
    .filter((r) => (r.source !== 'vim' || prefs.vimMode) && (r.source !== 'sublime' || prefs.sublimeKeymap))
    .map((r) => {
      const old =
        r.source === 'mac' && r.scope === 'global' ? prefs.keybindings?.[legacy[r.command]] : undefined;
      const override = r.source === 'user' ? undefined : prefs.shortcutOverrides?.[r.id];
      return {
        ...r,
        modified: override !== undefined || !!old,
        sequence: normalize(override ?? old ?? r.original),
      };
    });
  // User overrides outrank shipped presets in the same context.
  const priority = (r) => (r.source === 'user' ? 3 : r.modified ? 2 : 1);
  all.sort((a, b) => priority(a) - priority(b));
  const seen = new Set();
  for (const row of [...all].reverse()) {
    const key = row.scope + '|' + row.sequence;
    row.shadowed = !!row.sequence && seen.has(key);
    if (row.sequence) seen.add(key);
  }
  return all;
}
function commandBinding(rows, cmd, scope) {
  return [...rows]
    .reverse()
    .find((r) => r.command === cmd && (!scope || r.scope === scope) && r.sequence && !r.shadowed);
}
function keyEvent(e) {
  if (
    e.isComposing ||
    e.keyCode === 229 ||
    ['Control', 'Meta', 'Alt', 'Shift', 'CapsLock', 'Process', 'Unidentified', 'Dead'].includes(e.key)
  )
    return '';
  let name = e.key === ' ' ? 'space' : e.key.toLowerCase();
  // Option changes the produced character on a Mac. Recover the shortcut key when it produces a symbol.
  const physical = {
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Backquote: '`',
    Slash: '/',
    Period: '.',
    Comma: ',',
    Quote: "'",
    Semicolon: ';',
    Equal: '=',
    Minus: '-',
  };
  if (e.code && (e.altKey || e.shiftKey || e.metaKey) && !(name === '+' && e.code === 'Equal')) {
    if (/^Key[A-Z]$/.test(e.code) && (!/^[a-z]$/.test(name) || e.altKey))
      name = e.code.slice(3).toLowerCase();
    else if (/^Digit\d$/.test(e.code) && !/^\d$/.test(name)) name = e.code.slice(5);
    else if (physical[e.code]) name = physical[e.code];
  }
  return [
    e.ctrlKey ? 'ctrl' : null,
    e.altKey ? 'alt' : null,
    e.shiftKey && name !== '+' ? 'shift' : null,
    e.metaKey ? 'cmd' : null,
    keys[name] || name,
  ]
    .filter(Boolean)
    .join('-');
}
module.exports = {
  catalog, scopes, names, normalize, keySymbol, accelerator, commandBinding, keyEvent, canonicalCommand,
};
