// Centralized renderer custom events.
export const EVENTS = {
  editor: 't-note:editor',
  controlCommand: 't-note:control-command',
  pluginsChanged: 't-note:plugins-changed',
  openGuide: 't-note:open-guide',
};

export function dispatchEditorEvent(command, extra = {}) {
  const detail = { command, ...extra };
  window.dispatchEvent(new CustomEvent(EVENTS.editor, { detail, cancelable: true }));
  return detail;
}

export function onEditorEvent(listener) {
  const handler = (event) => listener(event.detail?.command, event.detail);
  window.addEventListener(EVENTS.editor, handler);
  return () => window.removeEventListener(EVENTS.editor, handler);
}

export function dispatchControlCommand(target, detail) {
  target?.dispatchEvent(new CustomEvent(EVENTS.controlCommand, { bubbles: true, detail }));
  return Boolean(detail.handled);
}

export function onControlCommand(node, listener) {
  node.addEventListener(EVENTS.controlCommand, listener);
  return () => node.removeEventListener(EVENTS.controlCommand, listener);
}

export function emitPluginsChanged() {
  window.dispatchEvent(new Event(EVENTS.pluginsChanged));
}

export function onPluginsChanged(listener) {
  window.addEventListener(EVENTS.pluginsChanged, listener);
  return () => window.removeEventListener(EVENTS.pluginsChanged, listener);
}

export function emitOpenGuide() {
  window.dispatchEvent(new Event(EVENTS.openGuide));
}

export function onOpenGuide(listener) {
  window.addEventListener(EVENTS.openGuide, listener);
  return () => window.removeEventListener(EVENTS.openGuide, listener);
}
