const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const destination = path.resolve('build');
async function build() {
  const out = fs.mkdtempSync(path.join(process.cwd(), '.t-note-build-'));
  try {
    const outputs = await Promise.all([
      esbuild.build({
        entryPoints: {
          main: 'src/main/index.cjs',
          preload: 'src/preload/index.cjs',
        },
        bundle: true,
        platform: 'node',
        format: 'cjs',
        target: 'node24',
        external: ['electron'],
        outdir: out,
        outExtension: { '.js': '.cjs' },
        minify: true,
        legalComments: 'eof',
        metafile: true,
      }),
      esbuild.build({
        entryPoints: {
          index: 'src/renderer/main.jsx',
        },
        bundle: true,
        platform: 'browser',
        format: 'esm',
        target: 'chrome142',
        outdir: out,
        splitting: true,
        chunkNames: 'chunks/[name]-[hash]',
        assetNames: 'assets/[name]-[hash]',
        loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'dataurl' },
        define: { 'process.env.NODE_ENV': '"production"' },
        minify: true,
        legalComments: 'eof',
        metafile: true,
      }),
    ]);
    fs.copyFileSync('src/renderer/index.html', path.join(out, 'index.html'));
    const packages = new Set();
    for (const result of outputs)
      for (const input of Object.keys(result.metafile.inputs)) {
        const match = input.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)/);
        if (match) packages.add(match[1]);
      }
    const notices = [];
    for (const pkg of [...packages].sort()) {
      const lic = fs
        .readdirSync(pkg)
        .find((f) => /^licen[sc]e(?:\..*)?$/i.test(f) && fs.statSync(path.join(pkg, f)).isFile());
      if (lic)
        notices.push(
          pkg.replace(/^node_modules\//, '') + '\n' + fs.readFileSync(path.join(pkg, lic), 'utf8'),
        );
    }
    fs.writeFileSync(path.join(out, 'THIRD-PARTY-NOTICES.txt'), notices.join('\n\n'));
    fs.rmSync(destination, { recursive: true, force: true });
    fs.renameSync(out, destination);
  } finally {
    if (fs.existsSync(out)) fs.rmSync(out, { recursive: true, force: true });
  }
}
build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
