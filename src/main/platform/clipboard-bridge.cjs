const { CHANNELS } = require('../../shared/ipc.cjs');

// Vim's register API reads synchronously, while Electron 44 reads the macOS clipboard asynchronously.
// Keep the renderer request pending until we can reply with a structured-cloneable string.
function installClipboardReader(ipcMain, clipboard, trusted) {
  ipcMain.on(CHANNELS.clipboardText, async (event) => {
    let text = '';
    let timeout;
    try {
      if (trusted(event)) {
        const value = await Promise.race([
          clipboard.readText(),
          new Promise((resolve) => {
            timeout = setTimeout(() => resolve(''), 1500);
          }),
        ]);
        if (typeof value === 'string') text = value;
      }
    } catch {
      // The pasteboard can be unavailable, or access may be denied.
    } finally {
      clearTimeout(timeout);
      if (!event.sender.isDestroyed()) event.returnValue = text;
    }
  });
}
module.exports = { installClipboardReader };
