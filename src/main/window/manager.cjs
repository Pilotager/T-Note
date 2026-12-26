'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { CHANNELS, LANGUAGE_ARG_PREFIX, PAGE_URL, SCHEMES } = require('../../shared/ipc.cjs');

function createWindowManager({
  app,
  BrowserWindow,
  dialog,
  shell,
  nativeTheme,
  screen,
  userDir,
  bundleDir,
  getLanguage,
  tr,
  getServices,
  flushDrafts,
  clearWindowDrafts,
}) {
  const windows = new Set();
  const preloadPath = path.join(bundleDir, 'preload.cjs');
  const headless = process.env.T_NOTE_HEADLESS === '1';
  const windowStatePath = userDir ? path.join(userDir, 'window-state.json') : null;
  let preferencesWindow = null;
  let quickCaptureWindow = null;
  let openedURL = null;
  let windowTheme;
  let contentProtection = false;
  let runInBackground = false;
  let quitting = false;
  let lastWindowState = null;
  const rememberWindows = !headless || process.env.T_NOTE_RESTORE_WINDOWS === '1';

  function loadWindowState() {
    if (lastWindowState) return lastWindowState;
    if (!windowStatePath || !rememberWindows) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(windowStatePath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        lastWindowState = parsed;
        return parsed;
      }
    } catch {}
    return null;
  }

  function persistWindowState() {
    if (!windowStatePath || !rememberWindows || quitting || !windows.size) return;
    try {
      const entries = [...windows]
        .filter((w) => !w.isDestroyed())
        .map((w) => ({
          ...w.getNormalBounds(),
          slot: w.layoutSlot,
          maximized: w.isMaximized(),
          fullscreen: w.isFullScreen(),
        }));
      if (!entries.length) return;
      const next = { ...entries[0], windows: entries };
      const tmp = windowStatePath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 });
      fs.renameSync(tmp, windowStatePath);
      lastWindowState = next;
    } catch {}
  }

  function restoreWindows() {
    const saved = loadWindowState();
    const entries = Array.isArray(saved?.windows) ? saved.windows : [];
    const slots = new Set();
    for (const entry of entries) {
      if (!Number.isSafeInteger(entry?.slot) || entry.slot < 0 || slots.has(entry.slot)) continue;
      slots.add(entry.slot);
      createWindow(null, null, entry);
    }
    if (!windows.size) createWindow();
  }

  function resolveInitialBounds(restored) {
    const saved = restored || loadWindowState();
    const defaults = { width: 1200, height: 833 };
    if (!saved || !screen) return defaults;
    const raw = {
      width: Math.max(640, Number(saved.width) || defaults.width),
      height: Math.max(400, Number(saved.height) || defaults.height),
      x: Number.isFinite(saved.x) ? saved.x : undefined,
      y: Number.isFinite(saved.y) ? saved.y : undefined,
    };
    try {
      const area =
        raw.x !== undefined && raw.y !== undefined
          ? screen.getDisplayMatching({ x: raw.x, y: raw.y, width: raw.width, height: raw.height }).workArea
          : screen.getPrimaryDisplay().workArea;
      const width = Math.min(raw.width, area.width);
      const height = Math.min(raw.height, area.height);
      const result = { width, height, maximized: Boolean(saved.maximized) };
      if (raw.x !== undefined && raw.y !== undefined) {
        const cascade = restored ? 0 : windows.size * 28;
        const maxX = area.x + Math.max(0, area.width - width);
        const maxY = area.y + Math.max(0, area.height - height);
        result.x = Math.min(maxX, Math.max(area.x, raw.x + cascade));
        result.y = Math.min(maxY, Math.max(area.y, raw.y + cascade));
      }
      return result;
    } catch {
      return { width: raw.width, height: raw.height };
    }
  }

  function present(w, focus = false) {
    if (headless || !w || w.isDestroyed()) return;
    w.show();
    if (focus) w.focus();
  }

  function sharedWebPreferences(extra = {}) {
    return {
      additionalArguments: [LANGUAGE_ARG_PREFIX + getLanguage()],
      preload: preloadPath,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      ...(headless ? { backgroundThrottling: false } : {}),
      ...extra,
    };
  }

  function refreshAppearance(theme) {
    windowTheme = theme || 'kanagawa';
    const appearance = getServices().themeAppearance(windowTheme);
    if (nativeTheme.themeSource !== appearance) nativeTheme.themeSource = appearance;
  }

  function syncAppearance() {
    refreshAppearance(windowTheme);
  }

  function syncLanguageTitle() {
    if (preferencesWindow && !preferencesWindow.isDestroyed()) preferencesWindow.setTitle(tr('Preferences'));
  }

  function setContentProtection(enabled) {
    contentProtection = Boolean(enabled);
    for (const w of windows) {
      if (!w.isDestroyed()) w.setContentProtection(contentProtection);
    }
    if (preferencesWindow && !preferencesWindow.isDestroyed()) {
      preferencesWindow.setContentProtection(contentProtection);
    }
    if (quickCaptureWindow && !quickCaptureWindow.isDestroyed()) {
      quickCaptureWindow.setContentProtection(contentProtection);
    }
  }

  function setRunInBackground(enabled) {
    runInBackground = Boolean(enabled);
  }

  function setQuitting(value) {
    if (value) persistWindowState();
    quitting = Boolean(value);
  }

  function showOrCreateWindow() {
    const w = firstWindow();
    if (w && !w.isDestroyed()) {
      if (w.isMinimized()) w.restore();
      present(w, true);
      return w;
    }
    return createWindow();
  }

  function broadcast(channel, payload, skipWebContentsId) {
    for (const w of windows) {
      if (!w.isDestroyed() && w.webContents.id !== skipWebContentsId) w.webContents.send(channel, payload);
    }
  }

  function notifyPreferencesChanged(detail, skipWebContentsId) {
    if (
      preferencesWindow &&
      !preferencesWindow.isDestroyed() &&
      preferencesWindow.webContents.id !== skipWebContentsId
    )
      preferencesWindow.webContents.send(CHANNELS.changed, detail);
  }

  function owner() {
    const w = BrowserWindow.getFocusedWindow();
    return windows.has(w) ? w : [...windows][0];
  }

  function firstWindow() {
    return [...windows][0];
  }

  function hasWindow(win) {
    return windows.has(win);
  }

  function hasAnyWindow() {
    return windows.size > 0;
  }

  function clipperFolder() {
    return path.join(
      app.isPackaged ? process.resourcesPath : app.getAppPath(),
      app.isPackaged ? 'clipper' : 'integrations/clipper',
    );
  }

  function openPreferences(tab = 'general') {
    if (preferencesWindow && !preferencesWindow.isDestroyed()) {
      present(preferencesWindow, true);
      preferencesWindow.webContents.send(CHANNELS.action, { name: 'preferences', payload: { tab } });
      return;
    }
    const w = new BrowserWindow({
      width: 870,
      height: 650,
      minWidth: 665,
      minHeight: 470,
      show: false,
      paintWhenInitiallyHidden: true,
      title: tr('Preferences'),
      vibrancy: 'hud',
      visualEffectState: 'active',
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 14, y: 14 },
      webPreferences: sharedWebPreferences(),
    });
    preferencesWindow = w;
    if (contentProtection) w.setContentProtection(true);
    w.on('closed', () => {
      preferencesWindow = null;
    });
    w.once('ready-to-show', () => present(w));
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.loadURL(PAGE_URL + '#preferences?tab=' + encodeURIComponent(tab));
  }

  function closePreferencesFor(sender) {
    if (BrowserWindow.fromWebContents(sender) === preferencesWindow) preferencesWindow?.close();
  }

  function openQuickCapture() {
    if (quickCaptureWindow && !quickCaptureWindow.isDestroyed()) {
      present(quickCaptureWindow, true);
      return quickCaptureWindow;
    }
    const width = 560;
    const height = 360;
    let position = {};
    try {
      if (screen) {
        const point = screen.getCursorScreenPoint();
        const area = screen.getDisplayNearestPoint(point).workArea;
        position = {
          x: Math.round(area.x + (area.width - width) / 2),
          y: Math.round(area.y + Math.max(48, (area.height - height) * 0.24)),
        };
      }
    } catch {}
    const w = new BrowserWindow({
      width,
      height,
      minWidth: 420,
      minHeight: 260,
      ...position,
      show: false,
      paintWhenInitiallyHidden: true,
      alwaysOnTop: true,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      title: tr('Quick Capture'),
      vibrancy: 'hud',
      visualEffectState: 'active',
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 12, y: 12 },
      webPreferences: sharedWebPreferences(),
    });
    quickCaptureWindow = w;
    if (contentProtection) w.setContentProtection(true);
    w.on('closed', () => {
      quickCaptureWindow = null;
    });
    w.once('ready-to-show', () => present(w, true));
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.loadURL(PAGE_URL + '#quick-capture');
    return w;
  }

  function closeQuickCaptureFor(sender) {
    if (BrowserWindow.fromWebContents(sender) === quickCaptureWindow) quickCaptureWindow?.close();
  }

  function routeNote(href, targetWindow) {
    try {
      const u = new URL(href);
      if (u.protocol !== `${SCHEMES.app}:` || u.host !== 'note') return;
      const args = {
        id: decodeURIComponent(u.pathname.slice(1)),
        anchor: decodeURIComponent(u.hash.slice(1)),
      };
      if (!targetWindow) {
        openedURL = args;
        return;
      }
      present(targetWindow);
      targetWindow.webContents.send(CHANNELS.action, { name: 'open', payload: args });
    } catch {}
  }

  function consumeInitialAction(sender) {
    const w = sender ? BrowserWindow.fromWebContents(sender) : null;
    if (w?.foldInitial) {
      const action = w.foldInitial;
      w.foldInitial = null;
      return action;
    }
    if (openedURL) {
      const action = { name: 'open', payload: openedURL };
      openedURL = null;
      return action;
    }
    return null;
  }

  function createWindow(name, payload, restored) {
    const initialBounds = resolveInitialBounds(restored);
    const used = new Set([...windows].map((w) => w.layoutSlot));
    let slot = restored?.slot ?? ((!windows.size && loadWindowState()?.slot) || 0);
    if (!Number.isSafeInteger(slot) || slot < 0) slot = 0;
    while (used.has(slot)) slot++;
    const webPreferences = sharedWebPreferences();
    webPreferences.additionalArguments.push('--t-note-slot=' + slot);
    if (!restored && windows.size) webPreferences.additionalArguments.push('--t-note-new-layout');
    const w = new BrowserWindow({
      title: 'T-Note',
      width: initialBounds.width,
      height: initialBounds.height,
      ...(initialBounds.x !== undefined ? { x: initialBounds.x, y: initialBounds.y } : {}),
      minWidth: 640,
      minHeight: 400,
      show: false,
      paintWhenInitiallyHidden: true,
      vibrancy: 'hud',
      visualEffectState: 'active',
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 14, y: 14 },
      webPreferences,
    });
    w.layoutSlot = slot;
    windows.add(w);
    if (contentProtection) w.setContentProtection(true);
    let boundsTimer = null;
    const scheduleBoundsSave = () => {
      if (!rememberWindows) return;
      clearTimeout(boundsTimer);
      boundsTimer = setTimeout(persistWindowState, 350);
    };
    w.on('resize', scheduleBoundsSave);
    w.on('move', scheduleBoundsSave);
    w.on('maximize', scheduleBoundsSave);
    w.on('unmaximize', scheduleBoundsSave);
    // Workspace shortcuts depend on renderer focus. Native menus still support mouse selection.
    w.webContents.setIgnoreMenuShortcuts(true);
    w.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
      else routeNote(url, w);
      return { action: 'deny' };
    });
    w.webContents.on('will-navigate', (event, url) => {
      if (url !== PAGE_URL) {
        event.preventDefault();
        if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
        else routeNote(url, w);
      }
    });
    const wid = w.webContents.id;
    w.on('close', (e) => {
      try {
        flushDrafts();
      } catch (error) {
        const discard =
          !headless &&
          dialog.showMessageBoxSync(w, {
            type: 'warning',
            buttons: [tr('Cancel'), tr('Discard & Close')],
            defaultId: 0,
            cancelId: 0,
            message: tr('Save failed'),
            detail: error.message,
          }) === 1;
        if (discard) {
          clearWindowDrafts(wid);
        } else {
          e.preventDefault();
          if (headless) dialog.showErrorBox(tr('Save failed'), error.message);
          return;
        }
      }
      clearTimeout(boundsTimer);
      persistWindowState();
      if (runInBackground && !quitting && windows.size === 1) {
        e.preventDefault();
        w.hide();
      }
    });
    w.on('closed', () => {
      clearTimeout(boundsTimer);
      windows.delete(w);
      persistWindowState();
      clearWindowDrafts(wid);
    });
    w.once('ready-to-show', () => {
      if (initialBounds.maximized && !headless) w.maximize();
      if (restored?.fullscreen && !headless) w.setFullScreen(true);
      scheduleBoundsSave();
      present(w);
    });
    w.loadURL(PAGE_URL);
    if (name) w.foldInitial = { name, payload };
    return w;
  }

  function sendAction(name, payload) {
    if (name === 'preferences') {
      openPreferences(payload?.tab);
      return;
    }
    if (name === 'openClipper') {
      shell.openPath(clipperFolder());
      return;
    }
    const w = owner();
    if (w) w.webContents.send(CHANNELS.action, { name, payload });
    else createWindow(name, payload);
  }

  async function chooseDirectory(title) {
    const r = await dialog.showOpenDialog({
      title: tr(title),
      properties: ['openDirectory', 'createDirectory'],
    });
    return r.canceled ? null : r.filePaths[0];
  }

  async function printNote(note, asPdf, parentWindow, options = {}) {
    if (!note) throw Error('Select a note first.');
    const printWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        ...sharedWebPreferences(),
        backgroundThrottling: false,
      },
    });
    printWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    printWindow.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith(PAGE_URL)) event.preventDefault();
    });
    const crashed = new Promise((_, reject) => {
      printWindow.webContents.once('render-process-gone', (_e, details) => {
        reject(Error('Print renderer exited: ' + (details?.reason || 'crashed')));
      });
    });
    try {
      const params = new URLSearchParams({
        note: note.id,
        title: options.includeTitle === false ? '0' : '1',
        meta: options.includeMeta ? '1' : '0',
      });
      await Promise.race([printWindow.loadURL(PAGE_URL + '#print?' + params.toString()), crashed]);
      await Promise.race([
        printWindow.webContents.executeJavaScript(`new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>{clearInterval(check);reject(Error('Print preview timed out'))},18000)
   const check=setInterval(()=>{const root=document.querySelector('[data-print-ready]');if(!root||root.dataset.printReady==='pending')return
    clearTimeout(timeout);clearInterval(check);root.dataset.printReady==='yes'?resolve(true):reject(Error(root.dataset.error||'Print preview failed'))
   },40)
  })`),
        crashed,
      ]);
      if (asPdf) {
        const out = await dialog.showSaveDialog(parentWindow, {
          defaultPath: (note.title || 'Note').replace(/[/:]/g, '-') + '.pdf',
          filters: [{ name: 'PDF', extensions: ['pdf'] }],
        });
        if (out.canceled) return;
        const marginMap = {
          default: { marginType: 'default' },
          compact: { margins: { top: 0.35, bottom: 0.35, left: 0.35, right: 0.35 } },
          wide: { margins: { top: 0.9, bottom: 0.9, left: 0.9, right: 0.9 } },
          none: { margins: { top: 0, bottom: 0, left: 0, right: 0 } },
        };
        const pageSize = ['A4', 'Letter', 'Legal', 'A5'].includes(options.pageSize) ? options.pageSize : 'A4';
        await fs.promises.writeFile(
          out.filePath,
          await printWindow.webContents.printToPDF({
            printBackground: true,
            pageSize,
            landscape: Boolean(options.landscape),
            ...(marginMap[options.margins] || marginMap.default),
          }),
        );
      } else {
        await new Promise((resolve, reject) =>
          printWindow.webContents.print({}, (ok, why) =>
            ok || /cancel/i.test(why) ? resolve() : reject(Error(why)),
          ),
        );
      }
    } finally {
      printWindow.destroy();
    }
  }

  return {
    refreshAppearance,
    syncAppearance,
    syncLanguageTitle,
    setContentProtection,
    setRunInBackground,
    setQuitting,
    showOrCreateWindow,
    broadcast,
    notifyPreferencesChanged,
    owner,
    firstWindow,
    hasWindow,
    hasAnyWindow,
    clipperFolder,
    openPreferences,
    closePreferencesFor,
    openQuickCapture,
    closeQuickCaptureFor,
    routeNote,
    consumeInitialAction,
    createWindow,
    restoreWindows,
    sendAction,
    chooseDirectory,
    printNote,
  };
}

module.exports = { createWindowManager };
