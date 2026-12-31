// The command typed into the terminal for each kind of file.
export const quote = s => /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`;
const noExt = p => p.replace(/\.[^./]+$/, '');
const base = p => p.split('/').pop();

function java(path, text, tmp) {
  const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  const pkg = (code.match(/^\s*package\s+([\w.]+)\s*;/) || [, ''])[1], folder = pkg.replaceAll('.', '/');
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
  // The folder the package starts from, so classes in other files are found.
  const root = pkg && (dir === folder || dir.endsWith('/' + folder)) ? dir.slice(0, dir.length - folder.length).replace(/\/$/, '') : dir;
  const out = quote(tmp);
  return `javac -d ${out} -sourcepath ${quote(root || '.')} ${quote(path)} && java -cp ${out} ${(pkg ? pkg + '.' : '') + noExt(base(path))}`;
}
const compile = cc => (p, _t, tmp) => `mkdir -p ${quote(tmp)} && ${cc} ${quote(p)} -o ${quote(tmp + '/' + noExt(base(p)))} && ${quote(tmp + '/' + noExt(base(p)))}`;
const RUN = {
  py: p => `python3 ${quote(p)}`, java, js: p => `node ${quote(p)}`, mjs: p => `node ${quote(p)}`, ts: p => `node ${quote(p)}`,
  sh: p => `bash ${quote(p)}`, rb: p => `ruby ${quote(p)}`, swift: p => `swift ${quote(p)}`, go: p => `go run ${quote(p)}`,
  c: compile('cc'), cpp: compile('c++'), cc: compile('c++'), html: p => `open ${quote(p)}`,
};
export const canRun = ext => Object.hasOwn(RUN, ext);
// A leading "-" would be read as an option, so such names get "./" in front.
export const command = (ext, path, text, tmp) => RUN[ext](path.startsWith('-') ? './' + path : path, text, tmp);
export function debugCommand(path, points) {
  const stops = points.flatMap(b => ['-c', quote(`b ${b.path}:${b.line}`)]);
  return ['python3 -m pdb', ...stops, ...(points.length ? ['-c', 'c'] : []), quote(path)].join(' ');
}
