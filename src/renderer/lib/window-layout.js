// Slot zero retains the pre-multiwindow keys. Closed slots can be reused.
export function layoutKey(name) {
  const slot = globalThis.fold?.windowSlot;
  return slot ? name + ':' + slot : name;
}

if (globalThis.fold?.freshLayout) {
  try {
    if (!sessionStorage.getItem('initializedLayout')) {
      for (const key of ['t-note-layout', 't-note-inspector', 't-note-positions-v1', 't-note-list-positions'])
        localStorage.removeItem(layoutKey(key));
      sessionStorage.setItem('initializedLayout', '1');
    }
  } catch {}
}
