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
  const error = [...text.matchAll(/^((?:\w+\.)*[A-Z]\w*(?:Error|Exception|Exit|Warning|Interrupt|Iteration))(?::|$)/gm)].at(-1)?.[1];
  if (python >= 0 || at.length && /^(SyntaxError|IndentationError|TabError)\b/m.test(text)) return { name: (error || 'Error').split('.').pop(), at };
  if ((m = text.match(/^Exception in thread "[^"]*" ([\w.$]+)/m))) return { name: m[1].split(/[.$]/).pop(), at: [...text.slice(m.index).matchAll(/^\s+at [\w.$<>/]+\(([\w$]+\.java):(\d+)\)/gm)].map(m => ({ file: m[1], line: +m[2] })).reverse() };
  if ((m = text.match(/^(.+?\.\w+):(\d+):(?:\d+:)? (?:fatal )?error: /m))) return { name: 'It didn’t compile', at: [{ file: m[1], line: +m[2] }] };
  if ((m = text.match(/^(?:Uncaught )?([A-Z]\w*Error)\b.*\n\s+at /m))) return { name: m[1], at: [...text.matchAll(/\(?((?:file:\/\/)?\/[^\s():]+):(\d+):\d+\)?$/gm)].map(m => ({ file: m[1].replace('file://', ''), line: +m[2] })).reverse() };
  if (/^(zsh|bash|-?\w*sh): .*(command not found|no such file)|^error: |Segmentation fault|^.*: fatal error|^Unable to locate a Java Runtime/im.test(text)) return { name: 'It couldn’t run', at: [] };
  return null;
}

export default ctx => {
  const { $, el, call, pref, base, dirOf, open } = ctx;
  const cv = Object.assign(document.createElement('canvas'), { width: 15, height: 12 }), g = cv.getContext('2d');
  const bubble = el('span', { className: 'say' }), bot = el('button', { id: 'robot', type: 'button', hidden: pref('robot') === false }, bubble, cv);
  $('editor').parentElement.insertBefore(el('div', { id: 'perch' }, bot), $('split'));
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
  bot.onclick = async () => { if (spot) { const s = spot; await open(s.path, s.line); feel('idle'); } else if (mood !== 'running') feel('happy', ['Hello!', 'Beep boop.', 'You’ve got this.', 'Nice code.'][Math.floor(Math.random() * 4)]); };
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
    feel('running');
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
      if (mine === watching) c ? feel('worried', where ? `${c.name}, line ${where.line}` : c.name, where) : feel('happy');
    }
    mark.dispose();
  }
  feel('idle');
  return {
    on: { theme: live, run: (t, path) => { watch(t, path); }, folder: () => { watching++; feel('idle'); } },
    commands: { robot: () => { bot.hidden = !bot.hidden; pref('robot', !bot.hidden); live(); } },
    names: [['Show or Hide the Robot', 'robot']],
  };
};
