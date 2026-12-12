'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { resolveImageData } = require('./image-io.cjs');

let exchangeModule;
let jsonBackupModule;
const getExchange = () => (exchangeModule ??= require('../exchange/index.cjs'));
const getJsonBackup = () => (jsonBackupModule ??= require('../exchange/import-json-backup.cjs'));

async function handleFileAction({
  name,
  payload,
  window,
  lib,
  userDir,
  dialog,
  tr,
  windowManager,
  refreshLanguage,
  onChanged,
}) {
  if (name === 'saveImage') {
    const resolved = await resolveImageData(payload.src, lib);
    const defaultName =
      (payload.alt
        ? String(payload.alt)
            .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
            .trim()
        : '') || resolved.name;
    const ext = path.extname(resolved.name) || '.png';
    const fullName = path.extname(defaultName) ? defaultName : defaultName + ext;
    const out = await dialog.showSaveDialog(window, {
      title: tr('Save Image As…'),
      defaultPath: fullName,
    });
    if (out.canceled || !out.filePath) return null;
    await fs.promises.writeFile(out.filePath, resolved.buffer);
    return out.filePath;
  }
  if (name === 'print' || name === 'pdf') {
    let targetNote = null;
    if (payload?.id) {
      try {
        targetNote = lib.command('note.get', { id: payload.id });
      } catch {}
    }
    await windowManager.printNote(targetNote, name === 'pdf', window, payload.options || {});
    return;
  }
  if (name === 'export') {
    const dir = await windowManager.chooseDirectory('Export notes to folder');
    if (!dir) return null;
    await getExchange().exportNotes(lib, dir, payload);
    return dir;
  }
  if (name === 'importJsonBackup') {
    const dir = await windowManager.chooseDirectory('Choose a JSON backup folder');
    if (!dir) return null;
    const summary = getJsonBackup().importJsonBackup(lib, dir);
    onChanged();
    return summary;
  }
  if (name === 'importFiles' || name === 'importFolder' || name === 'importHtml') {
    const isHtmlOnly = name === 'importHtml';
    const r = await dialog.showOpenDialog(window, {
      title: tr(isHtmlOnly ? 'Import HTML Files' : 'Import Markdown or HTML'),
      properties: [name === 'importFolder' ? 'openDirectory' : 'openFile', 'multiSelections'],
      filters: [
        isHtmlOnly
          ? { name: 'HTML', extensions: ['html', 'htm'] }
          : { name: tr('Notes'), extensions: ['md', 'markdown', 'mdown', 'html', 'htm'] },
      ],
    });
    if (r.canceled) return null;
    const summary = await getExchange().importNotes(lib, r.filePaths, payload);
    onChanged();
    return summary.count || r.filePaths.length;
  }
  if (name === 'backup') {
    const r = await dialog.showSaveDialog(window, {
      title: tr('Back up library'),
      defaultPath: 'T-Note Backup.json',
    });
    if (r.canceled) return null;
    await getExchange().backupLibrary(lib, r.filePath);
    return r.filePath;
  }
  if (name === 'restoreBackup') {
    const r = await dialog.showOpenDialog(window, {
      title: tr('Restore T-Note backup'),
      properties: ['openFile'],
      filters: [{ name: tr('T-Note library'), extensions: ['json'] }],
    });
    if (r.canceled) return;
    const snapshot = require('../services/snapshots.cjs').readSnapshot(r.filePaths[0]);
    if (!Array.isArray(snapshot.notes) || !Array.isArray(snapshot.attachments)) throw Error('Invalid backup');
    const ok = await dialog.showMessageBox(window, {
      type: 'warning',
      message: tr('Replace the current library with this backup?'),
      detail:
        tr('{notes} notes · {files} attachments', {
          notes: snapshot.notes.length,
          files: snapshot.attachments.length,
        }) +
        '\n' +
        snapshot.notes
          .slice(0, 4)
          .map((n) => n.title || tr('Untitled'))
          .join(' · ') +
        '\n' +
        tr('T-Note will first save a recovery copy of this library.'),
      buttons: [tr('Cancel'), tr('Restore')],
      cancelId: 0,
      defaultId: 0,
    });
    if (ok.response !== 1) return;
    await getExchange().backupLibrary(lib, path.join(userDir, 'before-restore-' + Date.now() + '.json'));
    lib.restore(snapshot);
    const prefs = lib.prefs();
    refreshLanguage(prefs.language);
    windowManager.refreshAppearance(prefs.theme);
    onChanged();
    return true;
  }
  throw Error('Unknown file action');
}

module.exports = { handleFileAction };
