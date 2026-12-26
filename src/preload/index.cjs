'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const { CHANNELS, LANGUAGE_ARG_PREFIX } = require('../shared/ipc.cjs');

function listen(channel, callback) {
  const handler = (_event, data) => callback(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('fold', {
  windowSlot: Number(process.argv.find((a) => a.startsWith('--t-note-slot='))?.split('=')[1]) || 0,
  freshLayout: process.argv.includes('--t-note-new-layout'),
  initialLanguage: process.argv.find((a) => a.startsWith(LANGUAGE_ARG_PREFIX))?.split('=')[1],
  onLanguage: (cb) => listen(CHANNELS.language, cb),
  readClipboard: () => ipcRenderer.sendSync(CHANNELS.clipboardText),
  load: () => ipcRenderer.invoke(CHANNELS.load),
  command: (name, payload = {}) => ipcRenderer.invoke(CHANNELS.command, name, payload),
  edit: (id, patch, version, token, generation = false) =>
    ipcRenderer.send(CHANNELS.edit, { id, patch, version, token, generation }),
  service: (name, payload = {}) => ipcRenderer.invoke(CHANNELS.service, name, payload),
  file: (name, payload = {}) => ipcRenderer.invoke(CHANNELS.file, name, payload),
  system: (name, payload = {}) => ipcRenderer.invoke(CHANNELS.system, name, payload),
  onCommand: (cb) => listen(CHANNELS.action, cb),
  onChanged: (cb) => listen(CHANNELS.changed, cb),
  onSaved: (cb) => listen(CHANNELS.saved, cb),
  onError: (cb) => listen(CHANNELS.error, cb),
});
