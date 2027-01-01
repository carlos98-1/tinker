import { explain } from './tutor-words.js';
import { library } from './packages.js';

// The robot from the icon. It peeks over the bottom of the editor, watches programs run, and points at the line that crashed.
const HEAD = ['.......o.......', '.......k.......', '..kkkkkkkkkkk..', '.kbbbbbbbbbbbk.', '.kbsssssssssbk.', 'kkbsssssssssbkk', 'okbsssssssssbko', 'okbsssssssssbko', 'kkbsssssssssbkk', '.kbsssssssssbk.', '.kccccccccccck.', '..kkkkkkkkkkk..'];
const C = { k: '#1d2742', b: '#efe8cf', c: '#d5cba8', s: '#12204a', o: '#f59a1e', w: '#ffffff', g: '#6cf07a', y: '#ffd34d', a: '#8fd3ff' };
const px = (c, ...at) => at.map(([x, y]) => [x, y, c]);
const FACES = {
  idle: [...px('w', [5, 5], [5, 6], [9, 5], [9, 6]), ...px('g', [5, 8], [6, 9], [7, 9], [8, 9], [9, 8])],
  blink: [...px('w', [5, 6], [9, 6]), ...px('g', [5, 8], [6, 9], [7, 9], [8, 9], [9, 8])],
  left: [...px('w', [4, 5], [4, 6], [8, 5], [8, 6]), ...px('g', [6, 9], [7, 9], [8, 9])],
  right: [...px('w', [6, 5], [6, 6], [10, 5], [10, 6]), ...px('g', [6, 9], [7, 9], [8, 9])],
  happy: [...px('w', [4, 6], [5, 5], [6, 6], [8, 6], [9, 5], [10, 6]), ...px('g', [5, 8], [6, 8], [7, 8], [8, 8], [9, 8], [6, 9], [7, 9], [8, 9])],
  worried: [...px('w', [5, 5], [5, 6], [4, 5], [4, 6], [9, 5], [9, 6], [10, 5], [10, 6]), ...px('y', [5, 9], [6, 8], [7, 9], [8, 8], [9, 9]), ...px('a', [13, 3], [13, 4])],
  asleep: [...px('w', [4, 6], [5, 6], [9, 6], [10, 6]), ...px('g', [7, 9])],
};
const LOOK = { idle: 'watching', running: 'your program is running', happy: 'your program finished', worried: 'your program crashed', asleep: 'asleep' };

// Works out from what a program printed whether it crashed, and where. `text` starts with the command that was typed.
export function crash(text) {
  let m;
  if (/^KeyboardInterrupt\b|\^C/m.test(text)) return null;
  const python = text.lastIndexOf('Traceback (most recent call last)'), at = [...text.matchAll(/^\s*File "([^"]+)", line (\d+)/gm)].map(m => ({ file: m[1], line: +m[2] }));
  const error = [...text.matchAll(/^((?:\w+\.)*[A-Z]\w*(?:Error|Exception|Exit|Warning|Interrupt|Iteration))(?::|$)/gm)].at(-1), said = error ? text.slice(error.index + error[0].length).split('\n')[0].trim() : '';
  if (python >= 0 || at.length && /^(SyntaxError|IndentationError|TabError)\b/m.test(text)) return { name: (error?.[1] || 'Error').split('.').pop(), message: said, lang: 'py', at };
  if ((m = text.match(/^Exception in thread "[^"]*" ([\w.$]+)(?:: (.*))?/m))) return { name: m[1].split(/[.$]/).pop(), message: m[2] || '', lang: 'java', at: [...text.slice(m.index).matchAll(/^\s+at [\w.$<>/]+\(([\w$]+\.java):(\d+)\)/gm)].map(m => ({ file: m[1], line: +m[2] })).reverse() };
  if ((m = text.match(/^(.+?\.\w+):(\d+):(?:\d+:)? (?:fatal )?error: (.*)/m))) return { name: 'It didn’t compile', kind: 'build', message: m[3], lang: m[1].endsWith('.java') ? 'java' : '', at: [{ file: m[1], line: +m[2] }] };
  if ((m = text.match(/^(?:Uncaught )?([A-Z]\w*Error)\b(?:: )?(.*)\n\s+at /m))) return { name: m[1], message: m[2], lang: '', at: [...text.matchAll(/\(?((?:file:\/\/)?\/[^\s():]+):(\d+):\d+\)?$/gm)].map(m => ({ file: m[1].replace('file://', ''), line: +m[2] })).reverse() };
  if (/^(zsh|bash|-?\w*sh): .*(command not found|no such file)|^error: |Segmentation fault|^.*: fatal error|^Unable to locate a Java Runtime/im.test(text)) return { name: 'It couldn’t run', at: [] };
  return null;
}

export default ctx => {
  const { $, el, call, pref, base, dirOf, open } = ctx;
  const cv = Object.assign(document.createElement('canvas'), { width: 15, height: 12 }), g = cv.getContext('2d');
  const bubble = el('span', { className: 'say' }), bot = el('button', { id: 'robot', type: 'button', hidden: pref('robot') === false }, bubble, cv);
  $('split').before(el('div', { id: 'perch' }, bot));
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let mood = 'idle', timer = 0, nap = 0, spot = null, watching = 0;
  function draw(face) {
    g.clearRect(0, 0, 15, 12); C.k = ctx.dark() ? '#7c97ad' : '#1d2742';
    HEAD.forEach((r, y) => [...r].slice(0, 15).forEach((c, x) => { if (C[c]) { g.fillStyle = C[c]; g.fillRect(x, y, 1, 1); } }));
    if (mood === 'running') { g.fillStyle = Math.floor(Date.now() / 400) % 2 ? C.g : C.o; g.fillRect(7, 0, 1, 1); }
    for (const [x, y, c] of FACES[face]) { g.fillStyle = C[c]; g.fillRect(x, y, 1, 1); }
  }
  function live() {
    clearTimeout(timer); let wait = 0;
    if (mood === 'running') { draw(Math.floor(Date.now() / 700) % 2 ? 'left' : 'right'); wait = 350; }
    else if (mood === 'idle') { draw('idle'); wait = 2500 + Math.random() * 4000; }
    else draw(mood);
    if (wait && !still.matches && !bot.hidden) timer = setTimeout(() => { if (mood === 'idle') { draw('blink'); timer = setTimeout(live, 140); } else live(); }, wait);
  }
  function feel(next, words = '', where = null) {
    mood = next; spot = where; bot.className = next; bubble.textContent = words; bubble.hidden = !words;
    bot.title = where ? 'Show me the line' : ''; bot.setAttribute('aria-label', `Robot: ${words || LOOK[next]}` + (where ? '. Show the line.' : ''));
    clearTimeout(nap); nap = setTimeout(() => feel(next === 'idle' ? 'asleep' : 'idle'), next === 'idle' ? 240000 : next === 'happy' ? 4000 : next === 'worried' ? 30000 : 2 ** 31 - 1);
    live();
  }
  // ---------- the tutor: what the last error means, and hints one at a time ----------
  let last = null;
  const card = el('section', { id: 'tutor', hidden: true, tabIndex: -1, aria: { label: 'About this error' } }); $('perch').append(card);
  function shut() { if (card.hidden) return; const had = card.contains(document.activeElement); card.hidden = true; if (had) ctx.editor.view.focus(); }
  function teach() {
    if (!last) return ctx.say('No error to explain. Run a program first.');
    const e = last, { what, hints } = explain({ ...e, name: e.kind || e.name }), list = el('ol', { aria: { live: 'polite' } });
    const more = el('button', { className: 'main', onclick: () => { list.append(el('li', { textContent: hints[list.children.length] })); label(); list.lastChild.scrollIntoView({ block: 'nearest' }); } });
    const label = () => { const left = hints.length - list.children.length; more.hidden = !left; more.textContent = list.children.length ? `Another hint (${left} left)` : 'Give me a hint'; if (!left) card.focus(); };
    const lib = e.name === 'ModuleNotFoundError' && library(e.message.match(/No module named '([^']+)'/)?.[1] || ''), get = lib && el('button', { textContent: `Install ${lib}`, onclick: () => { shut(); ctx.installLibrary(lib); } });
    const go = e.where && el('button', { textContent: `Go to line ${e.where.line}`, onclick: () => open(e.where.path, e.where.line) });
    card.replaceChildren(el('header', {}, el('b', { textContent: e.name + (e.where ? `, ${base(e.where.path)} line ${e.where.line}` : '') }), el('button', { className: 'x', textContent: '×', title: 'Close', onclick: shut, aria: { label: 'Close' } })),
      el('p', { textContent: what }), list, el('footer', {}, more, ...(get ? [get] : []), ...(go ? [go] : [])));
    label(); card.style.maxHeight = Math.max(150, $('halves').clientHeight - 60) + 'px'; card.hidden = false; card.focus();
  }
  card.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } };
  function crashed(c, where) { last = { ...c, where }; feel('worried', where ? `${c.name}, line ${where.line}` : c.name, where); bot.title = 'What does this mean?'; bot.setAttribute('aria-label', `Robot: ${bubble.textContent}. Explain it.`); }

  bot.onclick = async () => { if (!card.hidden) return shut(); if (mood === 'worried' && last) { const s = spot; if (s) await open(s.path, s.line); feel('idle'); teach(); } else if (mood === 'worried' && !spot) { feel('idle'); ctx.go('tests'); } else if (spot) { const s = spot; await open(s.path, s.line); feel('idle'); } else if (mood !== 'running') feel('happy', ['Hello!', 'Beep boop.', 'You’ve got this.', 'Nice code.'][Math.floor(Math.random() * 4)]); };
  bot.onmousedown = e => e.preventDefault();
  addEventListener('keydown', () => { if (mood === 'asleep') feel('idle'); }, true);

  // The program's own words, from the command to where the terminal has got to.
  function printed(t, mark) {
    const b = t.x.buffer.active, out = [];
    for (let y = Math.max(0, mark.line); y <= b.baseY + b.cursorY; y++) { const l = b.getLine(y); if (!l) continue; const s = l.translateToString(true); if (l.isWrapped && out.length) out[out.length - 1] += s; else out.push(s); }
    return out.join('\n');
  }
  async function find(at, path) {      // the last place in the traceback that is one of the student's own files
    for (const s of [...at].reverse()) {
      let p = s.file.startsWith(ctx.folder + '/') ? s.file.slice(ctx.folder.length + 1) : s.file;
      for (const q of p.startsWith('/') ? [] : [p, (dirOf(path) ? dirOf(path) + '/' : '') + base(p)]) if (!q.startsWith('<') && await call('read', q).then(() => true, () => false)) return { path: q, line: s.line };
    }
    return null;
  }
  async function watch(t, path) {
    const mine = ++watching, mark = t.x.registerMarker(0), began = Date.now(); let quiet = 0, busySeen = false;
    feel('running'); last = null; shut();
    while (mine === watching && ctx.terms.has(t.id)) {
      await new Promise(r => setTimeout(r, 200));
      const busy = await call('termBusy', t.id).catch(() => true); busySeen ||= busy;
      // Java starts one program to build and another to run, so wait until it has been quiet for a moment.
      quiet = !busy && Date.now() - (t.last || 0) > 250 ? quiet + 1 : 0;
      if (quiet >= 2 && (busySeen || Date.now() - began > 1200)) break;
    }
    if (mine === watching) {
      if (!ctx.terms.has(t.id)) return feel('idle');
      const c = mark.isDisposed ? null : crash(printed(t, mark)), where = c && await find(c.at, path);
      if (mine === watching) c ? crashed(c, where) : feel('happy');
    }
    mark.dispose();
  }
  feel('idle');
  return {
    on: { theme: live, run: (t, path) => { watch(t, path); }, folder: () => { watching++; last = null; shut(); feel('idle'); },
      // From the Python debugger: { name, message, lang, where }. From the Tests view: 'start', or 'end' with { passed, failed }.
      crash: c => { watching++; crashed(c, c.where); },
      tests: (what, r = {}) => { watching++; if (what === 'start') { last = null; shut(); feel('running'); } else if (r.failed) { last = null; feel('worried', r.failed === 1 ? '1 test failed' : `${r.failed} tests failed`); } else if (r.passed) feel('happy', r.passed === 1 ? 'The test passed' : `All ${r.passed} tests passed`); else feel('idle'); } },
    commands: { robot: () => { bot.hidden = !bot.hidden; pref('robot', !bot.hidden); live(); }, explain: teach },
    names: [['Explain the Last Error', 'explain'], ['Show or Hide the Robot', 'robot']],
  };
};
