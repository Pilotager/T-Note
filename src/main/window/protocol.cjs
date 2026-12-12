'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { SCHEMES, UI_ORIGIN } = require('../../shared/ipc.cjs');

function registerPrivilegedSchemes(protocol) {
  protocol.registerSchemesAsPrivileged(
    [SCHEMES.ui, SCHEMES.asset].map((scheme) => ({
      scheme,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
    })),
  );
}

function isTrustedEvent(event) {
  return Boolean(event.senderFrame?.url.startsWith(UI_ORIGIN));
}

function installProtocols({ protocol, net, bundleDir, getLibrary }) {
  protocol.handle(SCHEMES.ui, (req) => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).slice(1);
    const dest = path.resolve(bundleDir, rel);
    if (
      u.hostname !== 'app' ||
      !dest.startsWith(bundleDir + path.sep) ||
      !/\.(html|js|css|woff2?|ttf|svg|png)$/.test(rel)
    )
      return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(dest).toString());
  });

  protocol.handle(SCHEMES.asset, (req) => {
    try {
      const u = new URL(req.url);
      if (u.hostname !== 'file') throw Error();
      const item = getLibrary().attachment(decodeURIComponent(u.pathname.slice(1)));
      const max = Number(u.searchParams.get('thumb'));
      if (
        [480, 960, 1600].includes(max) &&
        item.data.byteLength > 128000 &&
        /^image\/(png|jpeg)$/.test(item.mime)
      ) {
        const image = require('electron').nativeImage.createFromBuffer(item.data);
        if (!image.isEmpty() && image.getSize().width > max) {
          const thumb = image.resize({ width: max, quality: 'good' });
          item.data = item.mime === 'image/png' ? thumb.toPNG() : thumb.toJPEG(85);
        }
      }
      return new Response(item.data, {
        headers: {
          'content-type': item.mime,
          'cache-control': 'public, max-age=31536000, immutable',
          'access-control-allow-origin': '*',
          'content-security-policy': "default-src 'none'",
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

module.exports = { registerPrivilegedSchemes, isTrustedEvent, installProtocols };
