'use strict';

try {
  require('node:module').enableCompileCache?.();
} catch {}

const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  dialog,
  protocol,
  shell,
  clipboard,
  safeStorage,
  net,
  globalShortcut,
  nativeTheme,
  screen,
  Tray,
  nativeImage,
} = require('electron');
const path = require('node:path');
const { CHANNELS } = require('../shared/ipc.cjs');
const { resolveLanguage, translate } = require('../shared/locale.cjs');
const { openLibrary } = require('./storage/library.cjs');
const { seed } = require('./storage/seed.cjs');
const { createDraftStore } = require('./storage/drafts.cjs');
const { createKeymapManager } = require('./input/keymap.cjs');
const { installClipboardReader } = require('./platform/clipboard-bridge.cjs');
const { createServices } = require('./services/index.cjs');
const { registerPrivilegedSchemes, isTrustedEvent, installProtocols } = require('./window/protocol.cjs');
const { createWindowManager } = require('./window/manager.cjs');
const { createTrayManager } = require('./window/tray.cjs');
const { installNativeMenu } = require('./window/menu.cjs');
const { registerIpcHandlers } = require('./ipc/register.cjs');

const { resolveProfile } = require('./storage/profile.cjs');
const { directory: userDir, identity } = resolveProfile(app.getPath('appData'), process.env.T_NOTE_USER_DATA);
const headless = process.env.T_NOTE_HEADLESS === '1';
if (headless) app.dock?.hide();
// macOS uses the startup name to look up an existing profile's Keychain credentials.
app.setName(identity);
app.setPath('userData', userDir);
registerPrivilegedSchemes(protocol);

let appLanguage = 'en';
let lib = null;
let services = null;
let quitting = false;
let shutdownTask;

const tr = (label, values) => translate(appLanguage, label, values);

const drafts = createDraftStore({
  getLibrary: () => lib,
  broadcast: (channel, payload, skipId) => windowManager.broadcast(channel, payload, skipId),
  onChanged: (detail) => changed(detail),
});

const windowManager = createWindowManager({
  app,
  BrowserWindow,
  dialog,
  shell,
  nativeTheme,
  screen,
  userDir,
  bundleDir: __dirname,
  getLanguage: () => appLanguage,
  tr,
  getServices: () => services,
  flushDrafts: () => drafts.flush(),
  clearWindowDrafts: (wid) => drafts.clearWindow(wid),
});

const keymapManager = createKeymapManager({
  userDir,
  globalShortcut,
  shell,
  getLibrary: () => lib,
  getOwnerWindow: () => windowManager.owner(),
  createWindow: (name, payload) => windowManager.createWindow(name, payload),
  openQuickCapture: () => windowManager.openQuickCapture(),
});

const trayManager = createTrayManager({
  app,
  Tray,
  Menu,
  nativeImage,
  tr,
  windowManager,
});

function rebuildMenu() {
  installNativeMenu({
    app,
    Menu,
    prefs: lib.prefs(),
    userKeymap: keymapManager.getState().userKeymap,
    tr,
    sendAction: windowManager.sendAction,
    createWindow: windowManager.createWindow,
  });
}

function changed(detail = {}) {
  if (
    detail?.type === 'agent' &&
    [
      'create_note',
      'update_note',
      'patch_note',
      'update_section',
      'toggle_task',
      'batch_update_notes',
    ].includes(detail.action) &&
    detail.id
  ) {
    const list = lib.pref('agentUnread', []);
    if (!list.includes(detail.id))
      lib.command('prefs.set', { key: 'agentUnread', value: [...list, detail.id] });
  }
  windowManager.broadcast(CHANNELS.changed, detail);
  windowManager.notifyPreferencesChanged(detail);
}

function refreshLanguage(choice) {
  const next = resolveLanguage(choice, app.getPreferredSystemLanguages());
  if (next === appLanguage) return;
  appLanguage = next;
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(CHANNELS.language, next);
  }
  windowManager.syncLanguageTitle();
  trayManager.refreshMenu();
  rebuildMenu();
}

function setup() {
  app.setName('T-Note');
  lib = openLibrary(userDir, identity);
  lib.recoverDrafts();
  const prefs = lib.prefs();
  appLanguage = resolveLanguage(prefs.language, app.getPreferredSystemLanguages());
  seed(lib, appLanguage);
  installClipboardReader(ipcMain, clipboard, isTrustedEvent);
  services = createServices({
    library: lib,
    userDir,
    profileName: identity,
    onChange: changed,
    safeStorage,
    shell,
    dialog,
    chooseDirectory: (title) => windowManager.chooseDirectory(title || 'Choose Folder'),
  });
  windowManager.refreshAppearance(prefs.theme);
  windowManager.setContentProtection(prefs.contentProtection);
  windowManager.setRunInBackground(prefs.runInBackground);
  installProtocols({ protocol, net, bundleDir: __dirname, getLibrary: () => lib });
  registerIpcHandlers({
    ipcMain,
    BrowserWindow,
    clipboard,
    dialog,
    shell,
    userDir,
    lib,
    services,
    drafts,
    keymapManager,
    windowManager,
    trayManager,
    getLanguage: () => appLanguage,
    tr,
    refreshLanguage,
    rebuildMenu,
    onChanged: changed,
  });
  windowManager.restoreWindows();
  if (!headless) {
    const remind = () => {
      const day = require('../shared/markdown-tools.cjs').dateKey();
      if (!lib?.pref('taskReminders', false) || lib.pref('taskReminderDay', '') === day) return;
      const count = lib.command('task.list', { checked: false }).filter((t) => t.due && t.due <= day).length;
      const { Notification } = require('electron');
      if (!count || !Notification.isSupported()) return;
      const notice = new Notification({ title: tr('Task Center'), body: tr('{n} tasks due', { n: count }) });
      notice.on('click', () => {
        windowManager.showOrCreateWindow();
        windowManager.sendAction('tasks');
      });
      notice.show();
      lib.command('prefs.set', { key: 'taskReminderDay', value: day });
    };
    setInterval(remind, 60000).unref();
  }
  try {
    keymapManager.reload();
  } catch (err) {
    console.error(err.message);
  }
  rebuildMenu();
  trayManager.sync(Boolean(prefs.runInBackground));
  setImmediate(() => {
    Promise.resolve(services.start()).catch((error) =>
      windowManager.broadcast(CHANNELS.error, error.message),
    );
  });
}

app.on('open-url', (e, url) => {
  e.preventDefault();
  windowManager.routeNote(url, windowManager.firstWindow());
});
app.on('activate', () => {
  if (lib) windowManager.showOrCreateWindow();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('before-quit', (event) => {
  if (quitting || !lib) return;
  windowManager.setQuitting(true);
  event.preventDefault();
  if (shutdownTask) return;
  try {
    drafts.flush();
  } catch (err) {
    const discard =
      !headless &&
      dialog.showMessageBoxSync({
        type: 'warning',
        buttons: [tr('Cancel'), tr('Discard & Quit')],
        defaultId: 0,
        cancelId: 0,
        message: tr('Save failed'),
        detail: err.message,
      }) === 1;
    if (discard) {
      drafts.clearAll();
    } else {
      windowManager.setQuitting(false);
      if (headless) dialog.showErrorBox(tr('Save failed'), err.message);
      return;
    }
  }
  shutdownTask = Promise.resolve(services?.close())
    .catch((e) => console.error(e.message))
    .then(() => {
      quitting = true;
      trayManager.destroy();
      globalShortcut.unregisterAll();
      setImmediate(() => app.quit());
    });
});
app.on('will-quit', () => {
  lib?.close();
  lib = null;
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = windowManager.firstWindow();
    if (w) {
      if (!headless) {
        if (w.isMinimized()) w.restore();
        w.show();
        w.focus();
      }
    } else if (lib) {
      windowManager.createWindow();
    }
  });
  app
    .whenReady()
    .then(setup)
    .catch((e) => {
      console.error(e);
      dialog.showErrorBox(tr('T-Note could not open'), e.message);
      app.exit(1);
    });
}
