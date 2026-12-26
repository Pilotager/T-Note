// Centralized access to the Electron preload bridge (`globalThis.fold`).
export const getBridge = () => globalThis.fold;

export const fold = {
  get initialLanguage() {
    return globalThis.fold?.initialLanguage;
  },
  hasClipboardReader: () => typeof globalThis.fold?.readClipboard === 'function',
  readClipboard: () => globalThis.fold?.readClipboard?.() || '',
  load: () => globalThis.fold.load(),
  command: (name, payload) => globalThis.fold.command(name, payload),
  edit: (id, patch, version, token) => globalThis.fold.edit(id, patch, version, token, true),
  service: (name, payload) => globalThis.fold.service(name, payload),
  file: (name, payload) => globalThis.fold.file(name, payload),
  system: (name, payload) => globalThis.fold.system(name, payload),
  copyText: (text) =>
    globalThis.fold?.system ? globalThis.fold.system('copy', { text }) : navigator.clipboard.writeText(text),
  onLanguage: (cb) => globalThis.fold?.onLanguage?.(cb),
  onCommand: (cb) => globalThis.fold?.onCommand?.(cb),
  onChanged: (cb) => globalThis.fold?.onChanged?.(cb),
  onSaved: (cb) => globalThis.fold?.onSaved?.(cb),
  onError: (cb) => globalThis.fold?.onError?.(cb),
};

export function countUse(key) {
  void fold.system('usage.count',{key}).catch(()=>{});
}
