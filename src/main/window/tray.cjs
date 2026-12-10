'use strict';

function buildTemplateIcon(nativeImage) {
  // Crisp 32x32 (@2x Retina) monochrome folded-note glyph (BGRA bitmap, alpha-only template for macOS).
  const size = 32;
  const buf = Buffer.alloc(size * size * 4, 0);
  const put = (x, y, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    buf[i] = 0;
    buf[i + 1] = 0;
    buf[i + 2] = 0;
    buf[i + 3] = Math.max(buf[i + 3], a);
  };
  const rect = (x0, y0, x1, y1, a = 255) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) put(x, y, a);
    }
  };
  // Outer page frame (2px crisp strokes on @2x canvas: x 6..25, y 2..29)
  rect(6, 2, 19, 3);
  rect(6, 28, 25, 29);
  rect(6, 2, 7, 29);
  rect(24, 8, 25, 29);
  // Folded top-right corner
  rect(18, 2, 19, 9);
  rect(18, 8, 25, 9);
  for (let d = 0; d <= 6; d++) {
    put(19 + d, 2 + d, 255);
    put(19 + d, 3 + d, 220);
  }
  // Two horizontal note lines inside page
  rect(10, 14, 21, 15);
  rect(10, 20, 19, 21);

  const img = nativeImage.createFromBitmap(buf, { width: size, height: size, scaleFactor: 2 });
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
        label: tr('Quick Capture'),
        click: () => windowManager.openQuickCapture(),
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
