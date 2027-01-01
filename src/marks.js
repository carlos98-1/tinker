// A small language symbol for each kind of file, and the check that a new file's name has an ending.
const tag = (bg, ink, text, size = 8) => `<rect x=".5" y=".5" width="15" height="15" rx="2" fill="${bg}"/><text x="8" y="${8 + size * .36}" text-anchor="middle" font-family="Verdana,Arial,sans-serif" font-weight="700" font-size="${size}" fill="${ink}">${text}</text>`;
const paper = lines => `<path d="M3 1.500h7l3 3v10H3z" fill="#fff" stroke="#7a8aa0"/><path d="M10 1.500v3h3" fill="#d5dfee" stroke="#7a8aa0"/>${lines}`;
const python = '<path d="M8 1C5.500 1 5 2 5 3.200V5h3.500v.6H3.300C1.800 5.600 1 6.700 1 8.300s.8 2.700 2.100 2.700H4.500V9.300C4.500 8 5.500 7.300 6.700 7.300h2.900c1 0 1.700-.8 1.700-1.800V3.200C11.300 1.700 10 1 8 1z" fill="#3b78ad"/><path d="M8 15c2.500 0 3-1 3-2.200V11H7.500v-.6h5.200c1.500 0 2.300-1.100 2.300-2.700S14.200 5 12.900 5H12v1.700C12 8 11 8.700 9.800 8.700H6.900c-1 0-1.700.8-1.700 1.800v2.300C5.200 14.300 6 15 8 15z" fill="#f5c93a"/><circle cx="6.600" cy="2.900" r=".75" fill="#fff"/><circle cx="9.400" cy="13.100" r=".75" fill="#fff"/>';
const java = '<path d="M7.800.8c1.800 1.700-2.300 2.500-.5 4.600M10.200 2.400c-1.600 1.100-1.600 1.800-.6 3" fill="none" stroke="#e0701a" stroke-width="1.300" stroke-linecap="round"/><path d="M2.500 7h9v3.200A3.300 3.300 0 018.200 13.500H5.800A3.300 3.300 0 012.500 10.200z" fill="#4a7fb0"/><path d="M11.500 8h1a1.600 1.600 0 010 3.300h-1.200" fill="none" stroke="#4a7fb0" stroke-width="1.300"/><path d="M1.500 15h11" stroke="#4a7fb0" stroke-width="1.300" stroke-linecap="round"/>';
const MARKS = {
  py: python, java, js: tag('#f3d931', '#222', 'JS'), ts: tag('#3277c4', '#fff', 'TS'), html: tag('#dd4f27', '#fff', '&lt;&gt;'), css: tag('#2a6bd0', '#fff', '#', 11),
  json: tag('#5b6470', '#fff', '{ }'), xml: tag('#2f7d4f', '#fff', '&lt;/', 8), sql: tag('#7a55b5', '#fff', 'SQL', 6), db: tag('#2b6f8f', '#fff', 'DB', 8), md: tag('#44546a', '#fff', 'M', 10),
  c: tag('#5567b5', '#fff', 'C', 10), cpp: tag('#2f5f9e', '#fff', 'C+', 8), sh: tag('#222', '#7fe08a', '&gt;_', 8), swift: tag('#ee6a33', '#fff', 'S', 10), go: tag('#2aa3c4', '#fff', 'Go'), rb: tag('#b8281c', '#fff', 'Rb'),
  txt: paper('<path d="M5 7h6M5 9.500h6M5 12h4" stroke="#8a99ae"/>'), csv: paper('<path d="M5 7h6M5 9.500h6M5 12h6M8 6v7" stroke="#3a9152"/>'), other: paper(''),
};
const SAME = { sqlite: 'db', sqlite3: 'db', db3: 'db', mjs: 'js', cjs: 'js', jsx: 'js', tsx: 'ts', htm: 'html', svg: 'xml', cc: 'cpp', h: 'c', hpp: 'cpp', zsh: 'sh', bash: 'sh', pyw: 'py', ipynb: 'py', log: 'txt', tsv: 'csv' };
export function mark(path) {
  const e = (path.match(/\.([^./]+)$/) || [, ''])[1].toLowerCase(), key = Object.hasOwn(SAME, e) ? SAME[e] : e;
  const s = document.createElement('span');
  s.className = 'mark'; s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<svg viewBox="0 0 16 16">${Object.hasOwn(MARKS, key) ? MARKS[key] : MARKS.other}</svg>`;
  return s;
}
// A few well-known files really have no ending.
const BARE = /^(Makefile|Dockerfile|LICENSE|README|\..+)$/i;
export function needsEnding(path) {
  const n = path.split('/').pop();
  if (!n) return 'Type a file name.';
  return /[^.]\.[^.\s]+$/.test(n) || BARE.test(n) ? '' : `Add an ending, such as ${n.replace(/\.+$/, '') || 'main'}.py or ${n.replace(/\.+$/, '') || 'Main'}.java.`;
}
