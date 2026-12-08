const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
async function main() {
  const { packager } = await import('@electron/packager');
  const source = fs.mkdtempSync(path.join(os.tmpdir(), 't-note-package-'));
  try {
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
      arch: 'universal',
      out: path.resolve('dist'),
      overwrite: true,
      asar: true,
      prune: false,
      icon: path.resolve('assets/T-Note.icns'),
      extendInfo: {
        CFBundleURLTypes: [{ CFBundleURLName: 'T-Note Note', CFBundleURLSchemes: ['t-note'] }],
        NSHighResolutionCapable: true,
      },
      osxSign: false,
      quiet: true,
    });
    for (const dir of paths) {
      const application = path.join(dir, productName + '.app');
      execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', application], { stdio: 'pipe' });
      execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', application]);
      console.log(application);
    }
  } finally {
    fs.rmSync(source, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
