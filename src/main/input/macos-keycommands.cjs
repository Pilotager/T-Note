const { app, BrowserWindow, Menu } = require('electron');
const { canonicalCommand } = require('../../shared/keybindings.cjs');

function runNativeKey(command, sender, createWindow, flush) {
  const win = BrowserWindow.fromWebContents(sender);
  switch (canonicalCommand(command)) {
    case 'application:quit':
      app.quit();
      break;
    case 'application:hide':
      app.hide();
      break;
    case 'application:hide-other-applications':
      Menu.sendActionToFirstResponder('hideOtherApplications:');
      break;
    case 'application:unhide-all-applications':
      Menu.sendActionToFirstResponder('unhideAllApplications:');
      break;
    case 'application:bring-all-windows-to-front':
      Menu.sendActionToFirstResponder('arrangeInFront:');
      break;
    case 'application:minimize':
      win?.minimize();
      break;
    case 'application:zoom':
      if (win?.isMaximized()) win.unmaximize();
      else win?.maximize();
      break;
    case 'window:close':
      win?.close();
      break;
    case 'window:reload':
      flush();
      sender.reload();
      break;
    case 'window:toggle-full-screen':
      if (win) win.setFullScreen(!win.isFullScreen());
      break;
    case 'window:toggle-dev-tools':
      sender.toggleDevTools();
      break;
    case 'window:increase-font-size':
      sender.setZoomLevel(Math.min(4, sender.getZoomLevel() + 0.5));
      break;
    case 'window:decrease-font-size':
      sender.setZoomLevel(Math.max(-3, sender.getZoomLevel() - 0.5));
      break;
    case 'window:reset-font-size':
      sender.setZoomLevel(0);
      break;
    case 'window:new-workspace-window':
      createWindow();
      break;
    case 'core:new-note-in-separate-window':
      createWindow('newNote');
      break;
    case 'core:cut':
      sender.cut();
      break;
    case 'core:copy':
      sender.copy();
      break;
    case 'core:paste':
      sender.paste();
      break;
    case 'core:undo':
      sender.undo();
      break;
    case 'core:redo':
      sender.redo();
      break;
    case 'core:select-all':
      sender.selectAll();
      break;
    case 'core:paste-as-plain-text':
      sender.pasteAndMatchStyle();
      break;
    default:
      throw Error('Unknown macOS keyboard command.');
  }
}
module.exports = { runNativeKey };
