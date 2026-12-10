'use strict';

const fs = require('node:fs');
const path = require('node:path');
const keymap = require('../../shared/keybindings.cjs');

const GLOBAL_COMMANDS = [
  'application:show-and-focus-main-window',
  'application:toggle-main-window',
  'application:quick-note',
];

function createKeymapManager({
  userDir,
  globalShortcut,
  shell,
  getLibrary,
  getOwnerWindow,
  createWindow,
  openQuickCapture,
}) {
  const keymapPath = path.join(userDir, 'keymap.json');
  let userKeymap = {};
  let userKeymapError = '';
  let registeredGlobals = new Map();

  function readUserKeymap() {
    if (!fs.existsSync(keymapPath)) return {};
    const raw = fs.readFileSync(keymapPath, 'utf8').trim();
    if (!raw) return {};
    const map = require('json5').parse(raw);
    if (!map || typeof map !== 'object' || Array.isArray(map))
      throw Error('The keymap must be an object of selectors.');
    for (const [scope, pairs] of Object.entries(map)) {
      if (!scope || !pairs || typeof pairs !== 'object' || Array.isArray(pairs))
        throw Error('Invalid keymap selector: ' + scope);
      for (const [stroke, command] of Object.entries(pairs))
        if (!stroke.trim() || typeof command !== 'string' || !command.trim())
          throw Error('Invalid binding in ' + scope);
    }
    return map;
  }

  function makeHandler(cmd) {
    return () => {
      if (cmd === 'application:quick-note') {
        if (typeof openQuickCapture === 'function') openQuickCapture();
        else createWindow('newNote');
        return;
      }
      const w = getOwnerWindow();
      if (!w) {
        createWindow();
        return;
      }
      if (cmd === 'application:toggle-main-window' && w.isFocused() && w.isVisible()) {
        w.hide();
        return;
      }
      if (w.isMinimized()) w.restore();
      w.show();
      w.focus();
    };
  }

  function configureQuickNote(map = userKeymap) {
    const previous = registeredGlobals;
    const desired = new Map();
    if (getLibrary().pref('globalQuickNote', false))
      desired.set('Command+Option+Shift+N', 'application:quick-note');
    for (const [stroke, cmd] of Object.entries(map.global || {})) {
      const accelerator = keymap.accelerator(keymap.normalize(stroke));
      if (!accelerator || !GLOBAL_COMMANDS.includes(cmd))
        throw Error('Unsupported system binding: ' + stroke + ' → ' + cmd);
      desired.set(accelerator, cmd);
    }
    for (const acc of previous.keys()) globalShortcut.unregister(acc);
    const added = [];
    try {
      for (const [acc, cmd] of desired) {
        if (!globalShortcut.register(acc, makeHandler(cmd)))
          throw Error('Shortcut unavailable in macOS: ' + acc);
        added.push(acc);
      }
      registeredGlobals = desired;
    } catch (error) {
      for (const acc of added) globalShortcut.unregister(acc);
      for (const [acc, cmd] of previous) globalShortcut.register(acc, makeHandler(cmd));
      throw error;
    }
  }

  function reload() {
    try {
      const next = readUserKeymap();
      configureQuickNote(next);
      userKeymap = next;
      userKeymapError = '';
    } catch (e) {
      userKeymapError = e.message;
      throw e;
    }
  }

  function openFile() {
    if (!fs.existsSync(keymapPath)) fs.writeFileSync(keymapPath, '{}\n', { flag: 'wx' });
    return shell.openPath(keymapPath);
  }

  function getState() {
    return { userKeymap, userKeymapError };
  }

  return { configureQuickNote, reload, openFile, getState };
}

module.exports = { createKeymapManager };
