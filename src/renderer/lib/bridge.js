// Centralized access to the Electron preload bridge (`window.fold`).
export const getBridge = () => globalThis.fold;

export const fold = {
  get initialLanguage() {
    return window.fold?.initialLanguage;
  },
  hasClipboardReader: () => typeof window.fold?.readClipboard === 'function',
  readClipboard: () => window.fold?.readClipboard?.() || '',
  load: () => window.fold.load(),
  command: (name, payload) => window.fold.command(name, payload),
  edit: (id, patch, version, token) => window.fold.edit(id, patch, version, token, true),
  service: (name, payload) => window.fold.service(name, payload),
  file: (name, payload) => window.fold.file(name, payload),
  system: (name, payload) => window.fold.system(name, payload),
  copyText: (text) =>
    window.fold?.system ? window.fold.system('copy', { text }) : navigator.clipboard.writeText(text),
  onLanguage: (cb) => window.fold?.onLanguage?.(cb),
  onCommand: (cb) => window.fold?.onCommand?.(cb),
  onChanged: (cb) => window.fold?.onChanged?.(cb),
  onSaved: (cb) => window.fold?.onSaved?.(cb),
  onError: (cb) => window.fold?.onError?.(cb),
};
