// Says in plain words why a test failed. `fail` is what java/Tests.java or python/run_tests.py reported.
import { PIP } from './pip.js';

const last = t => (t || '').split(/[.$]/).pop(), a = w => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w, base = p => p.split('/').pop();
const quoted = x => x.s ? `"${x.v}"` : x.v, LONG = 70;
const short = x => { const t = quoted(x).replace(/\n/g, '↵'); return t.length > LONG ? t.slice(0, LONG - 3) + '…' + (x.s ? '"' : '') : t; };
const faceless = v => v.replace(/@[0-9a-f]{4,}\b|\bat 0x[0-9a-fA-F]+/g, '');      // where an object is in memory says nothing

// The part where two pieces of text differ: [same start, [only in a, only in b], same end].
export function difference(x, y) {
  let i = 0, j = 0; const most = Math.min(x.length, y.length);
  while (i < most && x[i] === y[i]) i++;
  if (i && /[\ud800-\udbff]/.test(x[i - 1])) i--;
  while (j < most - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
  if (j && /[\udc00-\udfff]/.test(x[x.length - j])) j--;
  return [x.slice(0, i), [x.slice(i, x.length - j), y.slice(i, y.length - j)], x.slice(x.length - j)];
}
function hint(e, g) {
  if (!e.s || !g.s) return '';
  if (e.v.toLowerCase() === g.v.toLowerCase()) return 'Only the capital letters are different.';
  if (e.v.replace(/\s/g, '') === g.v.replace(/\s/g, '')) return 'Only the spaces or line ends are different.';
  return '';
}
function equal(e, g, lang) {
  const t = last(e.type), u = last(g.type), same = faceless(e.v) === faceless(g.v);
  if (same && t && t === u && !e.s) return { text: `Expected and got two different ${t} objects that look the same.`, hint: `To be compared by what is inside them, ${t} needs ${lang === 'py' ? 'an __eq__' : 'an equals'} method.` };
  if (same && t && u && t !== u) return { text: `Expected ${short(e)} (${t}) but got ${short(g)} (${u}).`, hint: 'They look the same but are different types.' };
  const big = quoted(e).length > LONG || quoted(g).length > LONG || /\n/.test(e.v + g.v);
  return { text: big ? e.s && g.s ? 'The text that came out isn’t the text that was expected.' : 'What came out isn’t what was expected.' : `Expected ${short(e)} but got ${short(g)}.`, hint: hint(e, g), ...(big || e.s && g.s ? { expected: e, actual: g } : {}) };
}
const COMPARE = { Greater: 'greater than', GreaterEqual: 'at least', Less: 'less than', LessEqual: 'at most', '>': 'greater than', '>=': 'at least', '<': 'less than', '<=': 'at most' };
function python(f) {
  const x = f.args || {}, call = (f.call || '').replace(/^assert/, ''), msg = f.message || ''; let m;
  if (x.first && x.second) {
    const [g, e] = f.side === 0 ? [x.second, x.first] : [x.first, x.second];
    if (COMPARE[call]) return { text: `Expected ${short(x.first)} to be ${COMPARE[call]} ${short(x.second)}.` };
    if (call === 'NotEqual' || call === '!=') return { text: `Both are ${short(g)}, but they should be different.` };
    if (call === 'AlmostEqual') return { text: `Expected about ${short(e)} but got ${short(g)}.` };
    if (call === 'NotAlmostEqual') return { text: `${short(x.first)} and ${short(x.second)} are too close. They should be different.` };
    if (call === 'in') return { text: `Expected ${short(x.first)} to be in ${short(x.second)}.` };
    if (call === 'not in') return { text: `Expected ${short(x.first)} not to be in ${short(x.second)}.` };
    if (call === 'is not') return { text: `Expected anything but ${short(x.second)}.` };
    return equal(e, g, 'py');
  }
  if (x.a && x.b && COMPARE[call]) return { text: `Expected ${short(x.a)} to be ${COMPARE[call]} ${short(x.b)}.` };
  if (x.member && x.container) return { text: `Expected ${short(x.member)} ${call === 'NotIn' ? 'not ' : ''}to be in ${short(x.container)}.` };
  if (x.expr1 && x.expr2) return call === 'IsNot' ? { text: 'Both are the same object, but they should be different ones.' } : { text: `Expected ${short(x.expr2)} itself but got ${short(x.expr1)}.` };
  if (call === 'IsNone' && x.obj) return { text: `Expected None but got ${short(x.obj)}.` };
  if (call === 'IsNotNone') return { text: 'Expected a value but got None.' };
  if (/^(True|False)$/.test(call) && x.expr) return { text: `Expected ${call} but got ${short(x.expr)}.` };
  if (call === 'IsInstance' && x.obj && x.cls) return { text: `Expected ${a(last(x.cls.v.replace(/<class '(.+)'>/, '$1')))} but got ${short(x.obj)}, which is ${a(x.obj.type)}.` };
  if ((m = msg.match(/^(\w+) not raised(?: by (\w+))?/) || msg.match(/^DID NOT RAISE (?:<class ')?([\w.]+)/))) return { text: `Expected ${a(last(m[1]))}, but nothing went wrong${m[2] ? ' in ' + m[2] : ''}.` };
  if (f.code) return { text: `This isn’t true: ${f.code.replace(/^assert\s*/, '').replace(/\s+#.*$/, '').slice(0, 160)}`, note: msg.replace(/^assert\b[^]*/m, '').trim() };
  if ((m = msg.match(/^assert (.+)/m))) return { text: `This isn’t true: ${m[1].slice(0, 160)}`, note: msg.slice(0, m.index).trim() };
  return { text: msg.split('\n')[0] || 'The test failed.', own: true };
}
function java(f) {
  let msg = f.message || '', note = '', m;
  if ((m = msg.match(/^([^]*?) ==> ([^]*)$/))) [, note, msg] = m; else if ((m = msg.match(/^([^]+?) (expected(?::<| null| same|ed exception)[^]*|arrays? [^]*|expected:<[^]*)$/))) [, note, msg] = m;
  const say = o => ({ note, ...o });
  if ((m = msg.match(/^Expected ([\w.$]+) to be thrown, but nothing was thrown/i) || msg.match(/^Expected exception: ([\w.$]+)/))) return say({ text: `Expected ${a(last(m[1]))}, but nothing was thrown.` });
  if ((m = msg.match(/^unexpected exception type thrown[,;] expected: ?<([\w.$]+)> but was: ?<([\w.$]+)>/i))) return say({ text: `Expected ${a(last(m[1]))} but got ${a(last(m[2]))}.` });
  if ((m = msg.match(/^Unexpected exception thrown: ([\w.$]+)(?:: )?([^]*)/))) return say({ text: `Nothing should go wrong here, but it stopped with ${a(last(m[1]))}${m[2] ? ': ' + m[2].split('\n')[0] : ''}.` });
  const at = msg.match(/^(?:arrays?|iterables?) (?:contents differ at index|first differed at element) (\[.+?\])[,;]? /i), where = at ? ` at position ${at[1]}` : '';
  if ((m = msg.match(/^array lengths differ(?:ed)?, expected(?:: <|\.length=)(\d+)>?(?: but was: <| actual\.length=)(\d+)/))) return say({ text: `Expected ${m[1]} ${m[1] === '1' ? 'item' : 'items'} in the array but got ${m[2]}.` });
  if (/expected: not <null>$|^expected not null/i.test(msg)) return say({ text: 'Expected a value but got null.' });
  if ((m = msg.match(/^expected: not equal but was: <([^]*)>$/) || msg.match(/^Values should be different\. Actual: ([^]*)$/))) return say({ text: `Both are ${short({ v: m[1] })}, but they should be different.` });
  if (/^expected: not same/.test(msg) || /^expected not same/.test(msg)) return say({ text: 'Both are the same object, but they should be different ones.' });
  if ((m = msg.match(/execution (?:exceeded timeout of|timed out after) (\d+) ms/))) return say({ text: `This took longer than the ${m[1]} milliseconds allowed.` });
  if (f.more?.length) return { note: msg.replace(/^Multiple Failures[^]*|\s*\(\d+ failures?\)[^]*/, '').trim(), text: f.more.length === 1 ? why(f.more[0], 'java').text : `${f.more.length} checks failed. First: ${why(f.more[0], 'java').text}` };
  if ((m = msg.match(/^([^]*?)\s*\n?Expected: ([^]*?)\n\s*but: ([^]*)$/))) { const bare = s => s.replace(/^(is|was) /, '').replace(/^<([^]*)>$/, '$1'); return { note: m[1], text: /^was /.test(m[3]) ? `Expected ${short({ v: bare(m[2]) })} but got ${short({ v: bare(m[3]) })}` : `Expected ${short({ v: bare(m[2]) })}, but ${short({ v: m[3] })}` }; }      // assertThat
  let e = f.expected, g = f.actual;
  if (!e && (m = msg.match(/expected(?: same)?: ?<([^]*?)> (?:but )?was(?: not)?: ?<([^]*)>$/))) [e, g] = [{ v: m[1] }, { v: m[2] }];
  if (!e && (m = msg.match(/^expected null, but was:<([^]*)>$/))) [e, g] = [{ v: 'null' }, { v: m[1] }];
  if (e && g) { const r = equal(e, g, 'java'); return say({ ...r, text: where ? r.text.replace(/\.$/, where + '.') : r.text }); }
  if (!msg) return say(f.code ? { text: `This check failed: ${f.code.slice(0, 160)}`, own: true } : { text: 'This check failed.' });      // JUnit 4's assertTrue says nothing more
  return say({ text: msg.split('\n')[0], own: true });
}
const ends = s => /[.!?…]$/.test(s) ? s : s + '.';
// { text, note, hint, expected, actual }: one sentence, what the student wrote in the check, a tip, and the two values when it helps to see them in full.
export function why(f, lang) {
  if (!f) return { text: 'The test failed.' };
  const name = last(f.type), msg = (f.message || '').trim();
  if (f.type === 'exit') return { text: 'The whole program ended in the middle of this test.', hint: lang === 'java' ? 'Something it ran may have called System.exit().' : 'Something it ran may have called os._exit(), or Python itself crashed.' };
  if (f.wrong) { const r = lang === 'py' ? python(f) : java(f); return { ...r, note: r.note || f.note || '', text: r.own ? r.text : ends(r.text) }; }
  if (name === 'EOFError' || name === 'NoSuchElementException' && /^No line found/.test(msg)) return { text: 'The code waited for something to be typed, which can’t happen in a test.', hint: 'Move the part that asks into its own ' + (lang === 'py' ? 'function' : 'method') + ', and test the rest.' };
  if (name === 'StackOverflowError' || name === 'RecursionError') return { text: `A ${lang === 'py' ? 'function' : 'method'} kept calling itself and never stopped (${name}).` };
  if (name === 'SystemExit') return { text: 'The code ended the program with sys.exit() or exit().' };
  if (name === 'TestTimedOutException') return { text: `This took longer than the ${msg.match(/\d+ \w+/)?.[0] || 'time'} allowed.` };
  if (name === 'FixtureLookupError') return { text: `pytest has no fixture called "${msg.match(/'(\w+)'/)?.[1] || ''}". Check the names in the test’s brackets.` };
  return { text: ends(msg ? `${name}: ${msg.split('\n')[0].slice(0, 300)}` : name) };
}
// Why a whole Python file could not be loaded.
export function unloaded(f, path) {
  const name = f.type, msg = f.message || '', at = f.frames?.[0], it = base(at?.path || path), self = !at || at.path === path; let m;
  if (f.missing && name === 'ModuleNotFoundError') {
    const top = f.missing.split('.')[0]; return { text: `"${top}" isn’t one of your files and isn’t installed.`, hint: 'Check the spelling. If it is a library, install it with this command, then run the tests again.', command: `python3 -m pip install ${PIP[top] || top}` };
  }
  if ((m = msg.match(/^cannot import name '(.+?)' from '(.+?)'/))) return { text: `There is nothing called "${m[1]}" in ${m[2]}. Check the spelling.` };
  if (/^(SyntaxError|IndentationError|TabError)$/.test(name)) return { text: `Python can’t read ${it}: ${ends(msg)}`, hint: 'The mistake is on this line or just before it.' };
  if (name === 'EOFError' || name === 'SystemExit') return { text: `${it} ${name === 'EOFError' ? 'asks for something to be typed' : 'ends the program'} as soon as it is loaded, so its tests can’t run.`, hint: 'Put the code that runs the program under if __name__ == "__main__": and the tests can use the rest.' };
  return { text: `${it} stopped while it was being loaded. ${ends(msg ? `${name}: ${msg.split('\n')[0].slice(0, 300)}` : name)}`, hint: self ? '' : 'Code outside a function runs as soon as the file is imported.' };
}
export const took = ms => ms === undefined ? '' : ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`;
