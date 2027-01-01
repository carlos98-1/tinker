// Where a Java project keeps its code and its libraries. Used for live checking and for running tests.
import fs from 'node:fs';
import path from 'node:path';

const list = d => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } }, isDir = d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
export const jarsIn = dirs => dirs.flatMap(d => list(d).filter(e => e.name.endsWith('.jar')).map(e => path.join(d, e.name)));
export const jars = root => jarsIn([root, path.join(root, 'lib')]);
export const packageOf = text => (text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '').match(/^\s*package\s+([\w.]+)\s*;/) || [, ''])[1];
// The folder a file's package starts from, as a full path.
export function topOf(root, rel, pkg) {
  const dir = path.dirname(rel) === '.' ? '' : path.dirname(rel), p = pkg.replaceAll('.', '/');
  return path.join(root, p && (dir === p || dir.endsWith('/' + p)) ? dir.slice(0, dir.length - p.length) : dir).replace(/(.)\/$/, '$1');
}
// Every folder from `top` up to the open one, nearest first.
const above = (root, top) => { const out = []; for (let d = top; d === root || d.startsWith(root + path.sep); d = path.dirname(d)) out.push(d); return out; };
// The code a test may use: beside it, or where Maven, Gradle, IntelliJ and Eclipse keep what is being tested.
export function sourcesFor(root, top) {
  const out = [top];
  for (const d of above(root, top)) for (const s of ['src/main/java', 'src/main', 'src', 'main/java', 'main', '']) out.push(path.join(d, s));
  if (/^tests?$/i.test(path.basename(top)) && top !== root) for (const e of list(path.dirname(top))) if (e.isDirectory() && e.name[0] !== '.') { const d = path.join(path.dirname(top), e.name); if (list(d).some(f => f.name.endsWith('.java'))) out.push(d); }
  return [...new Set(out)].filter(isDir);
}
export const librariesFor = (root, top) => [...new Set(jarsIn(above(root, top).flatMap(d => [d, path.join(d, 'lib'), path.join(d, 'libs')])))];
export const resourcesFor = (root, top) => above(root, top).flatMap(d => ['src/test/resources', 'src/main/resources', 'resources'].map(s => path.join(d, s))).filter(isDir);
