const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const KEEP_LPROJ = /^(?:Base|en|zh_CN|zh_TW)(?:_(?:FEMININE|MASCULINE|NEUTER))?\.lproj$/;

function pruneUnusedLocales(application) {
  const dirs = [
    path.join(application, 'Contents', 'Resources'),
    path.join(application, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Versions', 'A', 'Resources'),
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.endsWith('.lproj') && !KEEP_LPROJ.test(entry.name)) {
        fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true });
      }
    }
  }
}

function createDmg({ application, productName, version, arch, outDir, iconPath }) {
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-dmg-'));
  const dmgPath = path.join(outDir, `${productName}-${version}-${arch}.dmg`);
  try {
    execFileSync('/usr/bin/ditto', [application, path.join(staging, `${productName}.app`)], { stdio: 'pipe' });
    fs.symlinkSync('/Applications', path.join(staging, 'Applications'));
    if (iconPath && fs.existsSync(iconPath)) {
      fs.copyFileSync(iconPath, path.join(staging, '.VolumeIcon.icns'));
      try {
        execFileSync('/usr/bin/SetFile', ['-a', 'C', staging], { stdio: 'pipe' });
      } catch {}
    }
    fs.rmSync(dmgPath, { force: true });
    execFileSync(
      '/usr/bin/hdiutil',
      [
        'create',
        '-volname',
        productName,
        '-srcfolder',
        staging,
        '-ov',
        '-format',
        'ULMO',
        dmgPath,
      ],
      { stdio: 'pipe' },
    );
    execFileSync('/usr/bin/hdiutil', ['verify', dmgPath], { stdio: 'pipe' });
    return dmgPath;
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

async function main() {
  const { packager } = await import('@electron/packager');
  const source = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-package-'));
  const appOut = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-app-'));
  const outDir = path.resolve('dist');
  const iconPath = path.resolve('assets/T-Note.icns');
  const arch = process.env.T_NOTE_ARCH || process.arch;
  try {
    fs.mkdirSync(outDir, { recursive: true });
    fs.cpSync('build', path.join(source, 'build'), { recursive: true });
    const { name, productName, version, description, main } = require('../package.json');
    fs.writeFileSync(path.join(source, 'package.json'), JSON.stringify({ name, version, description, main }));
    const paths = await packager({
      dir: source,
      name: productName,
      appBundleId: 'app.t-note.desktop',
      appVersion: version,
      appCategoryType: 'public.app-category.productivity',
      extraResource: [path.resolve('integrations/clipper')],
      executableName: productName,
      electronVersion: require('electron/package.json').version,
      platform: 'darwin',
      arch,
      out: appOut,
      overwrite: true,
      asar: true,
      prune: false,
      icon: iconPath,
      extendInfo: {
        CFBundleURLTypes: [{ CFBundleURLName: 'T-Note Note', CFBundleURLSchemes: ['t-note'] }],
        NSHighResolutionCapable: true,
      },
      osxSign: false,
      quiet: true,
    });
    for (const dir of paths) {
      const application = path.join(dir, productName + '.app');
      pruneUnusedLocales(application);
      execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', application], { stdio: 'pipe' });
      execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', application]);
      const dmgPath = createDmg({ application, productName, version, arch, outDir, iconPath });
      console.log(dmgPath);
    }
  } finally {
    fs.rmSync(source, { recursive: true, force: true });
    fs.rmSync(appOut, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
