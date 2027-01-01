// Bundles desktop/src into desktop/app, which the installer copies into Tinker.app.
import { build } from 'esbuild';
import { unzipSync } from 'fflate';
import { dirname } from 'node:path';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
process.chdir(import.meta.dirname);
await rm('app', { recursive: true, force: true });
await mkdir('app');
const pkg = JSON.parse(await readFile('package.json'));
await writeFile('app/package.json', JSON.stringify({ name: 'tinker', productName: pkg.productName, version: pkg.version, main: 'main.js' }, null, 2) + '\n');
const common = { absWorkingDir: import.meta.dirname, bundle: true, minify: true, logLevel: 'warning' };
await build({ ...common, minify: false, entryPoints: ['src/main.js', 'src/preload.js', 'src/main/table-worker.js', 'src/main/db-worker.js'], platform: 'node', format: 'cjs', external: ['electron', 'node-pty'], outdir: 'app' });
await build({ ...common, entryPoints: ['src/main/pretty.js'], platform: 'node', format: 'cjs', outdir: 'app/main' });
await build({ ...common, entryPoints: ['src/renderer.js'], format: 'iife', target: 'chrome130', outdir: 'app' });
await cp('src/index.html', 'app/index.html');
await writeFile('app/style.css', [await readFile('../static/style.css'), await readFile('../node_modules/@xterm/xterm/css/xterm.css'), await readFile('src/desktop.css'), await readFile('src/retro.css'), ...await Promise.all((await readdir('src/features')).filter(f => f.endsWith('.css')).sort().map(f => readFile('src/features/' + f)))].join('\n'));
// Helpers that run in the person's own Java or Python.
for (const d of ['java', 'python']) await cp('src/' + d, 'app/' + d, { recursive: true, filter: p => !p.includes('__pycache__') }).catch(e => { if (e.code !== 'ENOENT') throw e; });
// JUnit, unchanged from Maven Central, for the student's Java tests. It includes JUnit 4 and hamcrest. Its licences are put where they can be read.
const junit = await readFile('vendor/junit-platform-console-standalone-1.14.5.jar'); await writeFile('app/java/junit.jar', junit);
await mkdir('app/java/junit-licences'); for (const [name, data] of Object.entries(unzipSync(junit, { filter: f => /^(META-INF\/)?LICENSE[^/]*$/.test(f.name) }))) await writeFile('app/java/junit-licences/' + (name.startsWith('META-INF/') ? '' : 'inner-') + name.split('/').pop(), data);
// What tidies code: google-java-format (unchanged, from Maven Central) and ruff's formatter. pretty.js, above, holds Prettier.
await mkdir('app/tidy/licences', { recursive: true }); const gjf = await readFile('vendor/google-java-format-1.28.0-all-deps.jar'); await writeFile('app/tidy/java.jar', gjf);
for (const [name, data] of Object.entries(unzipSync(gjf, { filter: f => /^(META-INF\/)?LICENSE[^/]*$/.test(f.name) }))) await writeFile('app/tidy/licences/java-' + name.split('/').pop(), data);
await cp('../node_modules/@wasm-fmt/ruff_fmt/ruff_fmt_bg.wasm', 'app/tidy/python.wasm'); await cp('../node_modules/@wasm-fmt/ruff_fmt/LICENSE-MIT', 'app/tidy/licences/python-LICENSE'); await cp('../node_modules/prettier/LICENSE', 'app/tidy/licences/prettier-LICENSE');
// Pyright checks Python as it is typed. Only the program and what it knows about Python's own library are kept.
const pyright = '../node_modules/pyright', keep = ['LICENSE.txt', 'package.json', 'dist/pyright-internal.js', 'dist/pyright-langserver.js', 'dist/vendor.js', 'dist/typeshed-fallback/LICENSE', 'dist/typeshed-fallback/stdlib'];
for (const f of keep) await cp(`${pyright}/${f}`, `app/pyright/${f}`, { recursive: true });
// pandas doesn't describe its own types, and working them out takes pyright ten seconds. This is the official description, unchanged, from PyPI.
for (const [name, data] of Object.entries(unzipSync(await readFile('vendor/pandas_stubs-3.1.2.261202-py3-none-any.whl')))) if (!name.endsWith('/') && !/RECORD$|WHEEL$/.test(name)) { const to = 'app/pyright/stubs/' + name; await mkdir(dirname(to), { recursive: true }); await writeFile(to, data); }
await cp('title-icon.png', 'app/icon.png');
console.log('Built desktop/app');

// Packs the app, with the Mac terminal component, for the installer on GitHub Pages.
if (process.argv[2] === 'pack') {
  const { execFileSync } = await import('node:child_process');
  const { chmod } = await import('node:fs/promises');
  const { createHash } = await import('node:crypto');
  const pty = '../node_modules/node-pty', to = 'app/node_modules/node-pty';
  for (const f of ['package.json', 'LICENSE', 'lib', 'prebuilds/darwin-arm64', 'prebuilds/darwin-x64']) await cp(`${pty}/${f}`, `${to}/${f}`, { recursive: true, filter: p => !/\.(map|test\.js)$/.test(p) });
  for (const a of ['arm64', 'x64']) await chmod(`${to}/prebuilds/darwin-${a}/spawn-helper`, 0o755);
  await cp('icon.icns', 'app/icon.icns');
  const out = '../docs/desktop';
  await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
  execFileSync('bash', ['-c', `tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -C app -cf - . | gzip -n9 > ${out}/tinker-app.tar.gz`]);
  const sum = createHash('sha256').update(await readFile(`${out}/tinker-app.tar.gz`)).digest('hex');
  const { version, sums } = JSON.parse(await readFile('electron.json'));
  const fill = { ELECTRON: version, APP_SUM: sum, ARM_SUM: sums.arm64, X64_SUM: sums.x64, VERSION: pkg.version };
  const installer = (await readFile('install.sh', 'utf8')).replace(/__([A-Z0-9_]+?)__/g, (_, k) => fill[k]);
  await writeFile(`${out}/install.sh`, installer);
  // What an installed Tinker reads to see whether there is something newer.
  await writeFile(`${out}/version.json`, JSON.stringify({ version: pkg.version, news: pkg.news, installer: createHash('sha256').update(installer).digest('hex') }, null, 2) + '\n');
  console.log('Packed docs/desktop');
}
