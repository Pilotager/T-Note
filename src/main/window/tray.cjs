'use strict';

function buildTemplateIcon(nativeImage) {
  // Crisp 16x16 monochrome folded-note glyph (BGRA bitmap, alpha-only template for macOS).
  const size = 16;
  const buf = Buffer.alloc(size * size * 4, 0);
  const put = (x, y, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    buf[i] = 0;
    buf[i + 1] = 0;
    buf[i + 2] = 0;
    buf[i + 3] = a;
  };
  // Outer page outline (x: 3..12, y: 1..14) with folded top-right corner
  for (let x = 3; x <= 9; x++) put(x, 1);
  for (let x = 3; x <= 12; x++) put(x, 14);
  for (let y = 1; y <= 14; y++) put(3, y);
  for (let y = 4; y <= 14; y++) put(12, y);
  // Folded corner lines
  put(9, 2);
  put(9, 3);
  put(9, 4);
  put(10, 4);
  put(11, 4);
  put(10, 2);
  put(11, 3);
  // Two horizontal text lines inside the note
  for (let x = 5; x <= 10; x++) put(x, 7);
  for (let x = 5; x <= 9; x++) put(x, 10);

  const img = nativeImage.createFromBitmap(buf, { width: size, height: size, scaleFactor: 1 });
  if (typeof img.setTemplateImage === 'function') img.setTemplateImage(true);
  return img;
}

function createTrayManager({ app, Tray, Menu, nativeImage, tr, windowManager }) {
  let tray = null;

  function buildMenu() {
    return Menu.buildFromTemplate([
      {
        label: tr('Open T-Note'),
        click: () => windowManager.showOrCreateWindow(),
      },
      {
        label: tr('New Note'),
        click: () => {
          windowManager.showOrCreateWindow();
          windowManager.sendAction('newNote');
        },
      },
      { type: 'separator' },
      {
        label: tr('Preferences…'),
        click: () => windowManager.openPreferences('general'),
      },
      { type: 'separator' },
      {
        label: tr('Quit T-Note'),
        click: () => app.quit(),
      },
    ]);
  }

  function create() {
    if (tray || !Tray || !nativeImage) return;
    try {
      tray = new Tray(buildTemplateIcon(nativeImage));
      tray.setToolTip('T-Note');
      tray.setContextMenu(buildMenu());
      tray.on('click', () => windowManager.showOrCreateWindow());
    } catch (err) {
      console.error('TrayManager failed:', err.message);
      tray = null;
    }
  }

  function destroy() {
    if (tray) {
      tray.destroy();
      tray = null;
    }
  }

  function sync(enabled) {
    if (enabled) create();
    else destroy();
  }

  function refreshMenu() {
    if (tray) tray.setContextMenu(buildMenu());
  }

  return { sync, refreshMenu, destroy };
}

module.exports = { createTrayManager };
