// How Fast Is It?: runs a Python function on bigger and bigger inputs, draws how the work grows and names its Big-O.
const KINDS = [['list', 'a list of n random numbers'], ['sorted', 'a sorted list of n numbers'], ['number', 'the number n'], ['text', 'text with n letters'], ['missing', 'a number that isn’t in the list'], ['fixed', 'always the same:']];
const guess = a => /^(n|num|number|size|count|limit|max|k|m|steps?|depth)$/i.test(a) ? 'number' : /^(target|want(ed)?|key|x|value|val|item|goal|find|needle|query|search)$/i.test(a) ? 'missing' : /^(s|st|text|string|str\d?|word|sentence|phrase|msg|message)$/i.test(a) ? 'text' : 'list';
const SIZE = { '1': 0, 'log n': .3, '√n': .5, n: 1, 'n log n': 1.2, 'n²': 2, 'n² log n': 2.2, 'n³': 3, 'n⁴': 4, '2ⁿ': 50, 'n!': 60 };
const MEANS = { '1': 'The work stays the same however big the input is.', 'log n': 'Double the input and it does only a little more work. Halving what is left each time does this, as in binary search.', '√n': 'Make the input four times bigger and the work doubles.', n: 'Double the input and the work doubles. One loop over the input does this.', 'n log n': 'Double the input and the work slightly more than doubles. Good sorting does this.', 'n²': 'Double the input and the work goes up about four times. A loop inside a loop does this.', 'n² log n': 'Double the input and the work goes up a little more than four times.', 'n³': 'Double the input and the work goes up about eight times. Three loops inside each other do this.', 'n⁴': 'Double the input and the work goes up about sixteen times.', '2ⁿ': 'Each step up in n multiplies the work. It soon becomes too slow to finish. Calling itself twice each time does this.', 'n!': 'Trying every possible order does this. Beyond about 12 it takes far too long.' };
const few = n => n >= 1e6 ? +(n / 1e6).toFixed(1) + 'm' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : Math.round(n).toLocaleString('en-GB'), long = s => s < 1e-3 ? (s * 1e6).toPrecision(3) + ' µs' : s < 1 ? (s * 1e3).toPrecision(3) + ' ms' : s.toPrecision(3) + ' s';
const nice = m => { const p = 10 ** Math.floor(Math.log10(m || 1)); return [1, 2, 2.5, 5, 10].map(k => k * p).find(k => m <= k * 4) || 10 * p; };

function chart(el, points, line, show, title) {
  const W = 620, H = 260, L = 58, R = 14, T = 12, B = 34, svg = (t, a, text) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const k in a) e.setAttribute(k, a[k]); if (text !== undefined) e.textContent = text; return e; };
  const mx = points.at(-1)[0], my = Math.max(...points.map(p => p[1]), 1e-12), x = n => L + n / mx * (W - L - R), sy = nice(my), top = Math.ceil(my / sy) * sy, y = v => H - B - v / top * (H - T - B), s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'sp-chart', role: 'img', 'aria-label': title });
  for (let v = 0; v <= top * 1.001; v += sy) s.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'sp-grid' }), svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, v ? show(v) : '0'));
  const sx = nice(mx); for (let n = 0; n <= mx; n += sx) s.append(svg('text', { x: x(n), y: H - B + 17, 'text-anchor': 'middle' }, few(n))); s.append(svg('text', { x: (L + W - R) / 2, y: H - 2, 'text-anchor': 'middle' }, 'Size of the input, n'));
  if (line) s.append(svg('polyline', { points: line.map(([n, v]) => `${x(n)},${Math.min(H - B, y(Math.max(0, v)))}`).join(' '), class: 'sp-fit' }));
  for (const [n, v] of points) s.append(svg('circle', { cx: x(n), cy: y(v), r: 4, class: 'sp-dot' }));
  const cross = svg('line', { y1: T, y2: H - B, class: 'sp-cross', visibility: 'hidden' }); s.append(cross); const tip = el('div', { className: 'sp-tip', hidden: true }), box = el('div', { className: 'sp-box' }, s, tip);
  s.onpointermove = e => { const r = s.getBoundingClientRect(), at = (e.clientX - r.left) / r.width * W, p = points.reduce((a, b) => Math.abs(x(b[0]) - at) < Math.abs(x(a[0]) - at) ? b : a); cross.setAttribute('x1', x(p[0])); cross.setAttribute('x2', x(p[0])); cross.setAttribute('visibility', 'visible'); tip.hidden = false; tip.textContent = `n = ${p[0].toLocaleString('en-GB')}: ${show(p[1], true)}`; const left = x(p[0]) / W; tip.style.left = left * 100 + '%'; tip.style.transform = left > .7 ? 'translateX(calc(-100% - 8px))' : 'translateX(8px)'; };
  s.onpointerleave = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); }; return box;
}

export default ctx => {
  const { el, call, say, attempt } = ctx;
  const start = attempt(async () => {
    const d = ctx.cur(); if (!d || d.diff || ctx.ext(d.path) !== 'py') return say('Open a Python file first. This works on Python functions.');
    const path = d.path, KEY = 'speed:' + path, line = ctx.editor.view.state.doc.lineAt(ctx.editor.view.state.selection.main.head).number; if (!await ctx.save(ctx.active)) return;
    const found = await call('speedList', path); if (found.error) return say(`${found.error === 'SyntaxError' ? 'There is a typing mistake' : found.error} on line ${found.line}. Fix it first.`, true); if (!found.functions.length) return say('There are no functions in this file yet. Write one with def, then try again.');
    if (ctx.docs.has(KEY)) await ctx.drop(KEY);
    const fns = found.functions, which = el('select', { aria: { label: 'Function' }, onchange: () => ask() }, ...fns.map(f => el('option', { value: f.name, textContent: f.name }))), args = el('div', { className: 'sp-args' }), go = el('button', { className: 'primary', textContent: 'Measure' }), out = el('div', { className: 'sp-out', role: 'status' }); let busy = false;
    which.value = (fns.filter(f => f.line <= line && !f.no).at(-1) || fns.find(f => !f.no) || fns[0]).name; const fn = () => fns.find(f => f.name === which.value);
    function ask() {
      out.replaceChildren(); const f = fn(); go.disabled = !!f.no || !f.args.length; if (f.no) out.append(el('p', { textContent: `Tinker can’t measure this one, because ${f.no}.` })); else if (!f.args.length) out.append(el('p', { textContent: 'This function takes no input, so there is nothing to make bigger.' }));
      args.replaceChildren(...f.args.map(a => { const k = el('select', { aria: { label: `What ${a} is` }, onchange: () => { t.hidden = k.value !== 'fixed'; } }, ...KINDS.map(([v, s]) => el('option', { value: v, textContent: s }))), t = el('input', { type: 'text', value: '10', hidden: true, aria: { label: `Value of ${a}` } }); k.value = guess(a); if (k.value === 'missing' && f.args.length === 1) k.value = 'number'; const r = el('div', { className: 'sp-arg' }, el('code', { textContent: a }), ' is ', k, t); r.value = () => ({ kind: k.value, fixed: t.value }); return r; }));
    }
    const verdict = r => {
      const s = r.steps, t = r.time, hidden = s && t && t[1] < .25 && SIZE[t[0]] - SIZE[s[0]] >= .7, big = hidden ? t : s, pts = r.points.map(p => [p[0], p[1]]), times = r.points.filter(p => p[2]).map(p => [p[0], p[2]]), name = fn().name;
      if (!big) return [el('p', { textContent: 'There were too few sizes to tell how it grows. It was already slow on small inputs, or stopped with an error on most of them.' })];
      const table = el('table', {}, el('tr', {}, ...['n', 'Steps', 'Time'].map(h => el('th', { textContent: h }))), ...r.points.map(p => el('tr', {}, ...[p[0].toLocaleString('en-GB'), Math.round(p[1]).toLocaleString('en-GB'), p[2] ? long(p[2]) : ''].map(v => el('td', { textContent: v })))));
      return [el('p', { className: 'sp-big' }, el('b', { textContent: `O(${big[0]})` }), ` ${name} ${big[1] > .12 ? 'looks roughly like' : 'grows like'} ${big[0] === '1' ? 'a constant' : big[0]}`), el('p', { textContent: MEANS[big[0]] }),
        ...(hidden ? [el('p', { className: 'sp-note', textContent: `Your own lines only run ${s[0] === '1' ? 'a fixed number of' : 'about ' + s[0]} times, but the time grows faster. Something built in is doing the rest. Common ones are “in” on a list, sorted(), slicing, count(), adding to text, and very large numbers.` }), el('h2', { textContent: 'Time taken' }), chart(el, times, t[2].map(([n, v]) => [n, v / 1e9]), long, `Time taken by ${name} as n grows`)] : []),
        el('h2', { textContent: 'Steps (lines of your code that ran)' }), chart(el, pts, s[2], (v, all) => all ? Math.round(v).toLocaleString('en-GB') + ' steps' : few(v), `Steps taken by ${name} as n grows`), el('p', { className: 'sp-dim', textContent: `Dots are what happened. The grey line is ${s[0] === '1' ? 'a constant' : s[0]}. It is a measurement on these inputs, not a proof, and other inputs can be faster or slower.` }), el('details', {}, el('summary', { textContent: 'Show the numbers' }), table)];
    };
    go.onclick = attempt(async () => {
      if (busy) { await call('speedStop'); return; } busy = true; go.textContent = 'Stop'; out.replaceChildren(el('p', { textContent: 'Trying bigger and bigger inputs. This can take about ten seconds…' })); which.disabled = true;
      try {
        if (ctx.docs.has(path) && ctx.isDirty(path) && !await ctx.save(path)) { out.replaceChildren(); return; } const r = await call('speedMeasure', path, which.value, [...args.children].map(a => a.value()));
        if (r.stopped) out.replaceChildren(el('p', { textContent: 'Stopped.' })); else if (r.slow) out.replaceChildren(el('p', { textContent: 'Even the smallest input took too long. Check for a loop that never ends.' }));
        else if (r.error) out.replaceChildren(el('p', { className: 'sp-bad', textContent: `${which.value} stopped with ${r.error}: ${r.text}` }), el('p', { textContent: r.error === 'LookupError' ? 'The function is no longer in the file. Close this tab and start again.' : 'Check that each input above is the kind the function expects.' + (r.error === 'NameError' ? ' Tinker loads the functions and values in your file, but not the parts that ask questions or print.' : '') }), ...(r.line ? [el('button', { className: 'small', textContent: `Go to line ${r.line}`, onclick: () => ctx.open(path, r.line) })] : []));
        else out.replaceChildren(...verdict(r));
      } catch (e) { out.replaceChildren(); throw e; } finally { busy = false; go.textContent = 'Measure'; which.disabled = false; }
    });
    ask(); ctx.openPane(KEY, path, `${ctx.base(path)} (speed)`, el('div', { className: 'sp' }, el('div', { className: 'sp-in' }, el('h1', { textContent: 'How fast is it?' }), el('p', { className: 'sp-dim', textContent: 'Tinker runs one function on bigger and bigger inputs and works out its Big-O.' }), el('div', { className: 'sp-arg' }, 'Function ', which), args, go, out)), () => { if (busy) call('speedStop'); });
  });
  return { commands: { speed: start }, names: [['How Fast Is It? (Big-O)', 'speed']], needsFolder: ['speed'] };
};
