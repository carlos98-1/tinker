// Bundles src/ and static/ into docs/, which is the folder GitHub Pages serves.
import { build } from 'esbuild';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const out = 'docs';
await rm(out, { recursive: true, force: true });
await cp('static', out, { recursive: true });
const common = { bundle: true, minify: true, target: ['safari16.4', 'chrome110'], loader: { '.py': 'text', '.java': 'text' }, logLevel: 'warning' };
await build({ ...common, entryPoints: { app: 'src/main.js', 'js-worker': 'src/js-worker.js' }, format: 'iife', outdir: out });
await build({ ...common, entryPoints: { 'py-worker': 'src/py-worker.js', 'java-worker': 'src/java-worker.js' }, format: 'esm', outdir: out, external: ['node:*'] });
await mkdir(`${out}/pyodide`);
for (const f of ['pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']) await cp(`node_modules/pyodide/${f}`, `${out}/pyodide/${f}`);
await mkdir(`${out}/java`);
const java = 'node_modules/@live-codes/java-wasm';
for (const f of ['compiler.wasm', 'compiler.wasm-deobfuscator.wasm', 'compile-classlib-teavm.bin', 'runtime-classlib-teavm.bin']) await cp(`${java}/dist/teavm/${f}`, `${out}/java/${f}`);
for (const f of ['LICENSE', 'THIRD-PARTY-NOTICES.md']) await cp(`${java}/${f}`, `${out}/java/${f}`);
await writeFile(`${out}/.nojekyll`, '');
const files = (await readdir(out, { recursive: true, withFileTypes: true })).filter(f => f.isFile() && !['sw.js', '.nojekyll'].includes(f.name))
  .map(f => `${f.parentPath}/${f.name}`.slice(out.length + 1)).sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(await readFile(`${out}/${f}`));
const sw = (await readFile('static/sw.js', 'utf8')).replace('__BUILD__', hash.digest('hex').slice(0, 10)).replace('__ASSETS__', JSON.stringify(['./', ...files.filter(f => f !== 'index.html')]));
await writeFile(`${out}/sw.js`, sw);
console.log('Built docs/');
