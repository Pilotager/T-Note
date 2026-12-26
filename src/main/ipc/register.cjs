'use strict';

const { nativeImage } = require('electron');
const { CHANNELS } = require('../../shared/ipc.cjs');
const { choices: languageChoices, diagnostic } = require('../../shared/locale.cjs');
const { runNativeKey } = require('../input/macos-keycommands.cjs');
const { isTrustedEvent } = require('../window/protocol.cjs');
const { handleFileAction } = require('./file-handlers.cjs');
const { resolveImageData } = require('./image-io.cjs');

function registerIpcHandlers({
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
  getLanguage,
  tr,
  refreshLanguage,
  rebuildMenu,
  onChanged,
}) {
  const usage = require('../services/usage.cjs').createUsage(userDir);
  const search = require('./search.cjs').createSearch(userDir, lib);
  const projects = require('../services/projects.cjs').createProjects({
    userDir,
    library: lib,
    chooseDirectory: windowManager.chooseDirectory,
    shell,
    onChanged,
  });
  const undoByWindow = new WeakMap();
  function rememberUndo(sender, change) {
    const old = undoByWindow.get(sender);
    if (old) clearTimeout(old.timer);
    change.timer = setTimeout(() => undoByWindow.delete(sender), 12000);
    change.timer.unref();
    undoByWindow.set(sender, change);
  }
  function handle(channel, fn) {
    ipcMain.handle(channel, async (e, ...args) => {
      if (!isTrustedEvent(e)) throw Error('Invalid app window');
      try {
        return await fn(e, ...args);
      } catch (err) {
        throw Error(diagnostic(getLanguage(), err.message || String(err)));
      }
    });
  }

  ipcMain.on(CHANNELS.edit, (e, payload) => {
    if (!isTrustedEvent(e) || typeof payload?.id !== 'string') return;
    drafts.enqueue(e.sender, payload);
  });

  handle(CHANNELS.load, () => {
    const db = lib.load();
    const { userKeymap, userKeymapError } = keymapManager.getState();
    return { ...db, prefs: { ...db.prefs, userKeymap, userKeymapError } };
  });

  handle(CHANNELS.command, (e, name, p = {}) => {
    if (name === 'prefs.set' && p.key === 'language' && !languageChoices.includes(p.value))
      throw Error('Unsupported language.');
    if (['note.discover', 'note.suggest', 'note.peek'].includes(name)) {
      if (name !== 'note.suggest' && drafts.hasPending()) drafts.flush();
      return search(e.sender.id, p, name);
    }
    const readOnlyCommands = new Set([
      'replace.preview',
      'agent.list',
      'agent.overview',
      'agent.detail',
      'revision.get',
      'library.health',
      'links.inspect',
      'links.plan',
      'reference.make',
      'reference.resolve',
      'note.related',
      'task.list',
      'revision.list',
      'note.get',
      'note.getMany',
      'note.backlinks',
      'note.search',
      'note.list',
      'book.list',
      'tag.list',
      'prefs.get',
      'library.catalog',
      'attachment.list',
    ]);
    const skipFlush = new Set([
      'agent.overview',
      'prefs.get',
      'book.list',
      'tag.list',
      'note.backlinks',
      'note.list',
      'revision.list',
      'attachment.list',
    ]);
    if (!skipFlush.has(name)) {
      if (name === 'note.get') {
        if (drafts.hasPending(p?.id)) drafts.flush(p.id);
      } else if (name === 'note.search') {
        if (drafts.hasPending()) drafts.flush();
      } else {
        drafts.flush();
      }
    }
    if (name === 'note.search' && p.interactive) return search(e.sender.id, p);
    if (name === 'edit.undo') {
      const undo = undoByWindow.get(e.sender);
      if (!undo || p.key !== undo.key) throw Error('Undo expired.');
      lib.transaction(() => {
        if (undo.books) {
          if (JSON.stringify(lib.books()) !== undo.after) throw Error('The notebook list has changed.');
          for (const b of undo.books) lib.command('book.update', b);
        } else lib.command('note.apply', { notes: undo.before });
      });
      clearTimeout(undo.timer);
      undoByWindow.delete(e.sender);
      onChanged();
      return true;
    }
    if (name === 'capture.save') {
      const original =
        p.destination === 'today'
          ? lib.command('daily.get')
          : p.destination
            ? lib.command('note.get', { id: p.destination.slice(5) })
            : null;
      const n = lib.command(name, p);
      const main = windowManager.firstWindow()?.webContents;
      windowManager.broadcast(CHANNELS.changed, { type: 'note', note: n }, e.sender.id);
      if (main && !main.isDestroyed()) {
        const key = require('node:crypto').randomUUID();
        rememberUndo(main, {
          key,
          before: [{ ...(original || { id: n.id, trashed: true }), expectedVersion: n.version }],
        });
        main.send(CHANNELS.changed, { type: 'undo', key, count: 1 });
      }
      return n;
    }
    const isBook = ['book.update', 'book.reorder'].includes(name);
    const undoable = [
      'note.trash',
      'note.restore',
      'note.bulk',
      'note.apply',
      'revision.restore',
      'note.update',
      'task.toggle',
    ].includes(name);
    const ids = undoable ? p.notes?.map((n) => n.id) || p.ids || [p.id] : [];
    const books = isBook ? lib.books() : null;
    const metadataOnly = ['note.trash', 'note.restore', 'note.bulk'].includes(name);
    const before = undoable
      ? metadataOnly
        ? lib.noteMetadata(ids)
        : lib.command('note.getMany', { ids })
      : [];
    let r;
    if (name === 'library.catalog') {
      const db = lib.loadCatalog();
      const { userKeymap, userKeymapError } = keymapManager.getState();
      return { ...db, prefs: { ...db.prefs, userKeymap, userKeymapError } };
    } else if (name === 'prefs.get') {
      const prefs = lib.command('prefs.get');
      const books = lib.command('book.list');
      const { userKeymap, userKeymapError } = keymapManager.getState();
      return { prefs: { ...prefs, userKeymap, userKeymapError }, books };
    } else if (name === 'book.createTree') {
      r = lib.transaction(() => {
        const parent = lib.command('book.create', p);
        for (const childName of p.children)
          lib.command('book.create', { name: childName, parentId: parent.id });
        for (const n of p.pages) lib.command('note.create', { ...n, bookId: parent.id });
        return parent;
      });
    } else if (name === 'book.reorder') {
      r = lib.transaction(() => {
        const books = lib.books();
        const other = books.find((b) => b.id === p.sibling);
        if (!other) throw Error('Notebook not found.');
        const peers = books.filter((b) => b.parentId === other.parentId && b.id !== p.id);
        peers.splice(peers.findIndex((b) => b.id === other.id) + (p.after ? 1 : 0), 0, { id: p.id });
        peers.forEach((b, position) =>
          lib.command('book.update', { id: b.id, parentId: other.parentId, position }),
        );
        return true;
      });
    } else if (name === 'note.markRead') {
      r = lib.command('prefs.set', {
        key: 'agentUnread',
        value: (lib.pref('agentUnread', []) || []).filter((id) => id !== p.id),
      });
    } else {
      r = lib.command(name, p);
    }

    if (name === 'prefs.set') {
      if (p.key === 'language') refreshLanguage(p.value);
      if (p.key === 'theme') windowManager.refreshAppearance(p.value);
      if (p.key === 'contentProtection') windowManager.setContentProtection(p.value);
      if (p.key === 'runInBackground') {
        windowManager.setRunInBackground(p.value);
        trayManager?.sync(Boolean(p.value));
      }
      if (['keybindings', 'shortcutOverrides', 'userKeymap', 'sublimeKeymap'].includes(p.key)) rebuildMenu();
      if (p.key === 'globalQuickNote') {
        try {
          keymapManager.configureQuickNote();
        } catch (err) {
          lib.command('prefs.set', { key: p.key, value: false });
          onChanged();
          throw err;
        }
      }
    }
    if (name === 'daily.open') usage.count('daily');
    if (books || before.length) {
      const key = require('node:crypto').randomUUID();
      const versions = new Map((Array.isArray(r) ? r : [r]).map((n) => [n.id, n.version]));
      if (books || before.some((n) => versions.get(n.id) !== n.version)) {
        rememberUndo(e.sender, {
          key,
          books,
          after: books ? JSON.stringify(lib.books()) : null,
          before: before.map((n) => ({ ...n, expectedVersion: versions.get(n.id) })),
        });
        e.sender.send(CHANNELS.changed, { type: 'undo', key, count: books ? 1 : before.length });
      }
    }
    if (!readOnlyCommands.has(name)) {
      let detail = {};
      if (
        ['task.toggle', 'note.update', 'note.create', 'note.duplicate', 'revision.restore'].includes(name) &&
        r?.id
      ) {
        detail = { type: 'note', note: r };
      } else if (['note.trash', 'note.restore', 'note.bulk'].includes(name) && Array.isArray(r)) {
        detail = { type: 'notes', notes: r };
      } else if (name === 'note.delete' && Array.isArray(r)) {
        detail = { type: 'notesDeleted', ids: r };
      } else if (name === 'note.discardEmpty' && r === true) {
        detail = { type: 'notesDeleted', ids: [p.id] };
      } else if (name === 'prefs.set') {
        detail = { type: 'prefs', key: p.key, value: p.value };
      } else if (name === 'note.markRead') {
        detail = { type: 'prefs', key: 'agentUnread', value: r };
      } else if (['book.create', 'book.update', 'book.reorder'].includes(name)) {
        detail = { type: 'books', books: lib.command('book.list') };
      } else if (['tag.create', 'tag.update'].includes(name)) {
        detail = { type: 'tags', tags: lib.command('tag.list') };
      }
      windowManager.broadcast(CHANNELS.changed, detail, e.sender.id);
      if (!['note', 'notes', 'notesDeleted'].includes(detail.type)) {
        windowManager.notifyPreferencesChanged(detail, e.sender.id);
      }
    }
    return r;
  });

  handle(CHANNELS.service, async (_e, name, p) => {
    if (
      ![
        'settings:get',
        'plugins:list',
        'url:title',
        'ai:suggest',
        'mcp:logs',
        'mcp:clearLogs',
        'mcp:test',
        'sync:diagnose',
      ].includes(name)
    )
      drafts.flush();
    const r = await services.call(name, p);
    if (name === 'ai:edit') usage.count('ai');
    if (['plugins:install', 'plugins:reload', 'plugins:toggle'].includes(name)) {
      windowManager.syncAppearance();
      onChanged({ type: 'settings' });
    }
    return r;
  });

  handle(CHANNELS.system, async (e, name, p = {}) => {
    if (name === 'usage.get') return usage.report();
    if (name === 'usage.enable' && typeof p.enabled === 'boolean') return usage.enable(p.enabled);
    if (name === 'usage.count') return usage.count(p.key);
    if (name.startsWith('project.')) {
      const result = await projects(name, p);
      if (name === 'project.open') usage.count('project');
      return result;
    }
    if (name === 'language') return getLanguage();
    if (name === 'openKeymap') return keymapManager.openFile();
    if (name === 'reloadKeymap') {
      keymapManager.reload();
      rebuildMenu();
      onChanged({ type: 'keymap', ...keymapManager.getState() });
      return true;
    }
    if (name === 'keyCommand')
      return runNativeKey(p.command, e.sender, windowManager.createWindow, drafts.flush);
    if (name === 'recordShortcut') {
      e.sender.setIgnoreMenuShortcuts(
        !!p.enabled || windowManager.hasWindow(BrowserWindow.fromWebContents(e.sender)),
      );
      return;
    }
    if (name === 'preferences') {
      windowManager.openPreferences(p.tab);
      return;
    }
    if (name === 'closePreferences') {
      windowManager.closePreferencesFor(e.sender);
      return;
    }
    if (name === 'openQuickCapture') {
      windowManager.openQuickCapture();
      return;
    }
    if (name === 'closeQuickCapture') {
      windowManager.closeQuickCaptureFor(e.sender);
      return;
    }
    if (name === 'openInMain') {
      const target = windowManager.showOrCreateWindow();
      if (p.id && target && !target.isDestroyed()) {
        windowManager.sendAction('open', { id: p.id, anchor: p.anchor });
      }
      return;
    }
    if (name === 'openClipper') return shell.openPath(windowManager.clipperFolder());
    if (name === 'ready') return windowManager.consumeInitialAction(e.sender);
    if (name === 'copy') return clipboard.writeText(String(p.text));
    if (name === 'readClipboardText') return clipboard.readText();
    if (name === 'copyRich') {
      const html = String(p.html || '').replace(
        /t-note-asset:\/\/file\/([a-f0-9]{16,128})/gi,
        (match, id) => {
          const item = lib.attachment(id);
          if (!item) return match;
          return 'data:' + item.mime + ';base64,' + item.data.toString('base64');
        },
      );
      clipboard.write({ text: String(p.text || ''), html });
      return true;
    }
    if (name === 'copyImage') {
      return resolveImageData(p.src, lib).then(({ buffer }) => {
        const img = nativeImage.createFromBuffer(buffer);
        if (img.isEmpty()) throw Error('Could not decode image.');
        clipboard.writeImage(img);
        return true;
      });
    }
    if (name === 'lookUp') {
      if (typeof e.sender.showDefinitionForSelection === 'function') {
        e.sender.showDefinitionForSelection();
        return true;
      }
      return false;
    }
    if (name === 'zoom') {
      const current = e.sender.getZoomFactor();
      const next =
        p.action === 'reset'
          ? 1
          : Math.max(0.6, Math.min(2.4, Math.round((current + (p.action === 'in' ? 0.1 : -0.1)) * 10) / 10));
      e.sender.setZoomFactor(next);
      return next;
    }
    if (name === 'newWindow') {
      windowManager.createWindow(p.id ? 'open' : 'newNote', { id: p.id });
      return;
    }
    if (name === 'external') {
      if (/^https?:\/\//i.test(p.url)) return shell.openExternal(p.url);
      return;
    }
    if (name === 'openData') return shell.openPath(userDir);
    if (name === 'flush') {
      drafts.flush();
      return;
    }
    throw Error('Unknown system action');
  });

  handle(CHANNELS.file, async (e, name, p = {}) => {
    drafts.flush();
    return handleFileAction({
      name,
      payload: p,
      window: BrowserWindow.fromWebContents(e.sender),
      lib,
      userDir,
      dialog,
      tr,
      windowManager,
      refreshLanguage,
      onChanged,
    });
  });
}

module.exports = { registerIpcHandlers };
