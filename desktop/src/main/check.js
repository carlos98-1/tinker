// Live checking for Python (pyright, which comes with Tinker) and Java (java/Check.java, run by the person's own JDK).
// The page sends the text of its open files here; answers go back as positions in that same text.
import { fork, spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { jars, packageOf, sourcesFor, topOf } from './javaproject.js';
import { PIP } from '../pip.js';

const REST = 5 * 60e3;          // a helper nobody has needed for this long is stopped, to give its memory back
const langOf = rel => /\.py$/i.test(rel) ? 'py' : /\.java$/i.test(rel) ? 'java' : '';
const linesOf = text => { const at = [0]; for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) at.push(i + 1); return at; };
const place = (lines, pos) => { let a = 0, b = lines.length - 1; while (a < b) { const c = (a + b + 1) >> 1; if (lines[c] <= pos) a = c; else b = c - 1; } return { line: a, character: pos - lines[a] }; };
const offset = (doc, p) => Math.min((doc.lines[p.line] ?? doc.text.length) + p.character, doc.text.length);

// Starts a helper when it is first needed, and again if it falls over, but not for ever.
function keeper(begin, onLost) {
  let now = null, falls = [], timer = 0, gone = false;       // begin(down, retry): `retry` forgets this one after a minute, without counting it as a fall
  const it = {
    get running() { return now; }, get broken() { return gone; },
    get() {
      if (now || gone) return now;
      const mine = now = begin(() => { if (now !== mine) return; now = null; falls = [...falls.filter(t => Date.now() - t < REST), Date.now()]; gone = falls.length > 3; onLost(gone); }, () => setTimeout(() => { if (now === mine) now = null; }, 60e3));
      return now;
    },
    stop() { clearTimeout(timer); const was = now; now = null; was?.stop(); },
    fresh() { it.stop(); falls = []; gone = false; },
    idle(yes) { clearTimeout(timer); if (yes && now) timer = setTimeout(it.stop, REST); },
  };
  return it;
}

/* ---------- Python ---------- */
// Only what would really stop a program is red. Things that often work anyway are amber or left out.
const RULES = {
  error: 'UndefinedVariable CallIssue AttributeAccessIssue SelfClsParameterName AbstractUsage Unhashable IndexIssue OperatorIssue',
  warning: 'MissingImports MissingModuleSource ArgumentType AssignmentType ReturnType Redeclaration UnusedExpression UnusedCoroutine InvalidStringEscapeSequence',
  none: 'GeneralTypeIssues FunctionMemberAccess TypedDictNotRequiredAccess NoOverloadImplementation InconsistentOverload InvalidTypeForm AssertTypeFailure InvalidTypeVarUse InvalidTypeArguments PrivateImportUsage OptionalMemberAccess OptionalSubscript OptionalIterable OptionalCall OptionalOperand OptionalContextManager PossiblyUnbound TypeCommentUsage UnsupportedDunderAll AssertAlwaysTrue UnusedExcept IncompatibleMethodOverride IncompatibleVariableOverride OverlappingOverload',
};
const severities = Object.fromEntries(Object.entries(RULES).flatMap(([level, names]) => names.split(' ').map(n => ['report' + n, level])));
const KIND = { 2: 'method', 3: 'function', 4: 'class', 5: 'property', 6: 'variable', 7: 'class', 8: 'interface', 9: 'namespace', 10: 'property', 13: 'enum', 14: 'keyword', 20: 'enum', 21: 'constant', 22: 'class', 25: 'type' };
const a = w => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;
const simple = t => t.replace(/^type\[(.+)\]$/, '$1').replace(/Literal\[.*?\]/g, l => /^Literal\[b?['"]/.test(l) ? 'str' : /^Literal\[(True|False)/.test(l) ? 'bool' : 'int');
// Pyright works out types more strictly than Python minds, so a complaint about them only counts when both sides are plain.
const PLAIN = /^(str|int|float|bool|bytes|(list|dict|tuple|set|range)\b(\[[^|]*\])?|number)$/;
const number = t => /^(_?SupportsFloatOrIndex|_?SupportsIndex|ConvertibleToFloat|ConvertibleToInt)$/.test(t) ? 'number' : simple(t);
// Rewords pyright's most common messages. Returns [message, severity], or null to leave the problem out.
function plainPython(d, marked, own, python, before) {
  const first = d.message.split('\n')[0], rule = d.code || ''; let m, level = d.severity === 1 ? 'error' : 'warning';
  if (!rule) {        // a mistake in how the line is written
    if (/^Expected ":"/.test(first)) return [marked.startsWith('=') ? 'Use == to compare two things. A single = stores a value.' : 'A ":" is missing here.', level];
    if (/^Expected expression/.test(first)) return [
      /^(else|elif|except|finally)$/.test(marked) ? `This ${marked} doesn’t belong to anything. It must line up with ${/^el/.test(marked) ? 'the if' : 'the try'} above it.`
        : /\+\+$/.test(before) ? 'Python has no ++. Write += 1 instead.' : marked === '&' ? 'Python uses the word "and" for this.' : marked === '|' ? 'Python uses the word "or" for this.'
        : 'Python expected a value here. Something is missing, or there is something extra.', level];
    if (/^Statements must be separated/.test(first)) return [/\bprint\s*$/.test(before) ? 'print needs brackets: print(…)' : /^[)\]}]/.test(marked) ? `There is one "${marked[0]}" too many.` : 'Something is missing or extra before this. Each instruction goes on its own line.', level];
    if (/^Try statement must/.test(first)) return ['A try needs an except or a finally after it.', level];
    if (/^Dictionary entries must/.test(first)) return ['Each entry in a dictionary needs a key and a value, such as "a": 1.', level];
    if (/^Invalid character/.test(first)) return [marked[0] === '!' ? 'Python uses the word "not" for this.' : 'This character isn’t allowed here. It may have been pasted from somewhere else: type it again.', level];
    if (/^Expected indented block/.test(first)) return ['The code after a ":" must be pushed in by 4 spaces. Write "pass" if you have nothing to put there yet.', level];
    if (/^Unexpected indentation|^Unindent not expected/.test(first)) return ['The spaces at the start of this line don’t match the lines around it.', level];
    if (/^Unindent amount does not match|^Unindent.*inconsistent/i.test(first)) return ['This line isn’t lined up with any block above. Check the spaces at its start.', level];
    if (/^Inconsistent use of tabs/.test(first)) return ['This line mixes tabs and spaces. Use 4 spaces instead.', level];
    if ((m = first.match(/^"(.)" was not closed/))) return [`This "${m[1]}" is never closed, or something is missing inside it.`, level];
    if (/^String literal is unterminated/.test(first)) return ['This text never ends. Add the closing quote.', level];
    if (/^Expected "in"/.test(first)) return ['A for loop needs the word "in" here, such as: for x in items', level];
    if (/after "\."/.test(first)) return ['Something is missing after the dot.', level];
    if (/^Expected (class|function|parameter|import|module|member|symbol)? ?name/i.test(first)) return [first.replace(/^Expected (.*?)\.?$/, 'A $1 is missing here.').replace('A import', 'An import'), level];
    return [first.replace(/[^.!?]$/, '$&.'), level];
  }
  switch (rule) {
    case 'reportUnhashable': return ['A list or dictionary can’t be used as a key or go in a set. Use text, a number or a tuple.', level];
    case 'reportMissingImports': case 'reportMissingModuleSource': {
      if (!python) return null;      // without a Python to look in, there is no telling what is installed
      const name = first.match(/"([^"]+)"/)?.[1] || '', top = name.split('.')[0];
      return name.startsWith('.') ? [`There is no file called ${name.replace(/^\.+/, '')} to import from here.`, level] : [`"${top}" isn’t one of your files and isn’t installed. If it is a library, type this in the terminal: python3 -m pip install ${PIP[top] || top}`, level];
    }
    case 'reportUndefinedVariable': return [`${first.match(/"[^"]*"/)?.[0] || 'This name'} doesn’t exist yet. Check the spelling, or give it a value before this line.`, level];
    case 'reportAttributeAccessIssue':
      if ((m = first.match(/^Cannot (?:access|assign to) attribute "(.+?)" for class "(.+?)"/))) {
        const c = simple(m[2]).replace(/\[.*/, '').replace(/\*$/, '');
        // Libraries describe their own types loosely, so only be sure about Python's own and the student's.
        if (/^(Function|Method|BuiltinFunction)Type$|^function$/.test(c)) return null;
        const sure = /^(str|int|float|bool|list|dict|tuple|set|bytes|range|object|TextIOWrapper)$/.test(c) || own.test(c);
        return [`"${m[1]}" doesn’t exist on ${own.test(c) ? c : a(c)}. Check the spelling.`, sure ? 'error' : 'warning'];
      }
      if ((m = first.match(/^"(.+?)" is not a known attribute of module "(.+?)"/)) || (m = first.match(/^"(.+?)" is unknown import symbol/))) return [m[2] ? `${m[2]} has nothing called "${m[1]}". Check the spelling.` : `"${m[1]}" isn’t in that file or library. Check the spelling.`, level];
      if (/"None"/.test(first)) return null;
      return [first, 'warning'];
    case 'reportCallIssue':
      if ((m = first.match(/^Expected (\d+) (?:more )?positional argument/))) return [`Too many values in the brackets: this takes ${m[1] === '0' ? 'none' : m[1]}.`, level];
      if ((m = first.match(/^Arguments? missing for parameters? (.+)$/))) return [`A value is missing for ${m[1].replace(/, (?=[^,]*$)/, ' and ')}.`, level];
      if ((m = first.match(/^No parameter named "(.+)"/))) return [`This has no option called "${m[1]}".`, level];
      if ((m = first.match(/^Object of type "(.+?)" is not callable/))) return [`This is ${a(simple(m[1]))}, not something that can be called with ( ).`, level];
      return /^No overloads/.test(first) ? null : [first, 'warning'];
    case 'reportOperatorIssue': case 'reportOptionalOperand':
      if (/"None"/.test(first)) return null;
      if ((m = first.match(/^Operator "(.+?)" not supported for types "(.+?)" and "(.+?)"/))) {
        const l = simple(m[2]), r = simple(m[3]), clear = PLAIN.test(l) && PLAIN.test(r); if (!clear) return null;
        return [`"${m[1]}" doesn’t work between ${a(l)} and ${a(r)}.${m[1] === '+' && [l, r].includes('str') && /int|float/.test(l + r) ? ' Use str(…) to turn the number into text, or int(…) to turn the text into a number.' : ''}`, level];
      }
      return null;
    case 'reportIndexIssue': return !/^("__getitem__"|__getitem__) method not defined on type/.test(first) ? null : [first.replace(/^(?:"__getitem__"|__getitem__) method not defined on type "(.+?)"/, (_x, t) => `You can’t use [ ] on ${a(simple(t))}`) + (first.includes('__getitem__') ? '.' : ''), level];
    case 'reportSelfClsParameterName': return [/"self"/.test(first) ? 'A method inside a class needs "self" as its first name in the brackets.' : first, level];
    case 'reportUnusedExpression': return [/==/.test(marked) ? 'This compares two things but does nothing with the answer. Use a single = to store a value.' : 'This line works something out but does nothing with it.', level];
    case 'reportArgumentType': case 'reportAssignmentType': case 'reportReturnType': {
      if ((m = first.match(/^Type "(.+?)" is not assignable to (?:declared type|return type) "(.+?)"/)) && PLAIN.test(simple(m[1])) && PLAIN.test(simple(m[2]))) return [`This is ${a(simple(m[1]))}, but ${rule === 'reportReturnType' ? 'the function says it returns' : 'the name was declared as'} ${a(simple(m[2]))}.`, level];
      if ((m = first.match(/^Argument of type "(.+?)" cannot be assigned to parameter "(.+?)" of type "(.+?)"/)) && !marked.endsWith(']') && PLAIN.test(simple(m[1])) && PLAIN.test(number(m[3]))) return [`This is ${a(simple(m[1]))}, but "${m[2]}" should be ${a(number(m[3]))}.`, level];
      return null;
    }
    case 'reportRedeclaration': return [first.replace(/^(\w+) declaration "(.+?)" is obscured by a declaration of the same name/, (_x, k, n) => `Another ${k.toLowerCase()} called "${n}" further down replaces this one`).replace(/\.?$/, '.'), level];
    case 'reportInvalidStringEscapeSequence': return ['Python doesn’t know this \\ code. Write \\\\ for a real backslash, or put r in front of the text.', level];
  }
  return [first.replace(/[^.!?]$/, '$&.'), level];
}
// Pyright answers in Markdown: a block of code, a line, then the explanation. The page shows them as plain text.
function fromMarkdown(md) {
  let code = md.match(/```\w*\n([\s\S]*?)\n?```/)?.[1] || '';
  const doc = md.replace(/```\w*\n[\s\S]*?```/, '').replace(/^\s*---\s*/m, '').replace(/```\w*\n([\s\S]*?)```/g, '$1').replace(/\\([\\`*_{}[\]()#+.!<>|~-])/g, '$1').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/[ \t]+$/gm, '').trim();
  code = code.replace(/\bLiteralString\b/g, 'str').replace(/\b_SupportsFloatOrIndex\b/g, 'float').replace(/\bSupportsIndex\b/g, 'int');
  const tidy = code.includes('\n') && /\(\n/.test(code) ? code.replace(/\(\n\s*/g, '(').replace(/,?\n\s*\)/g, ')').replace(/,\n\s*/g, ', ') : code;
  const short = doc.split(/\n\s*\n/).slice(0, 2).join('\n\n');
  return { code: tidy.replace(/(, )?\/(, )?(?=[^()]*\) ->)/g, (_x, l, r) => l && r ? ', ' : '').replace(/^\((?:function|method|class|variable|property|module|parameter|constant|field|type)\) /, k => k === '(class) ' ? 'class ' : k === '(module) ' ? 'module ' : '').replace(/^class class /, 'class '), doc: short.length > 420 ? short.slice(0, 417).trimEnd() + '…' : short };
}

function python(m, docs, report, lost) {
  const url = rel => pathToFileURL(path.join(m.root, rel)).href;
  let exe = null;
  return keeper(down => {
    const root = m.root, waiting = new Map(), sent = new Map(), seen = new Set(); let id = 0, c = null, done = false;
    const post = msg => { if (c?.connected) try { c.send({ jsonrpc: '2.0', ...msg }, () => {}); } catch {} };
    const ask = (method, params) => new Promise((ok, no) => { const n = ++id; waiting.set(n, { ok, no }); post({ id: n, method, params }); });
    const settings = () => ({
      // Pyright starts the Python it is given from inside the project, where a file called json.py would get in the way. The script moves out first.
      pythonPath: exe ? path.join(m.dir, 'python/apart') : path.join(m.dir, 'python/none'),
      analysis: { typeCheckingMode: 'basic', diagnosticMode: 'openFilesOnly', autoSearchPaths: true, useLibraryCodeForTypes: true, autoImportCompletions: false, logLevel: wide ? 'Information' : 'Error', diagnosticSeverityOverrides: severities, extraPaths: [...venv(root), path.join(m.dir, 'pyright/stubs')],
        ...(wide ? { include: wide, exclude: [] } : { exclude: ['**'] }) },   // only what is open and what it imports, never a walk through the whole folder
    });
    // Files pyright should search while something is renamed. It says "Found 3 source files" once it has them.
    let wide = null, listed = null;
    const widen = files => { wide = files; post({ method: 'workspace/didChangeConfiguration', params: { settings: null } }); return files && new Promise((ok, no) => { const t = setTimeout(() => no(new Error('too slow')), 15000); listed = () => { clearTimeout(t); ok(); }; }); };
    // Python's own functions have no explanation in pyright, so theirs come from the person's Python.
    let owner = null, words = null;
    async function builtIn(places) {
      const at = [places].flat().filter(Boolean)[0], file = at && fileURLToPath(at.uri), name = file && file.match(/typeshed-fallback.stdlib.(\w+)(?:.__init__)?\.pyi$/)?.[1]; if (!name) return '';
      const lines = (await fs.promises.readFile(file, 'utf8')).split('\n'), line = lines[at.range.start.line] || '', word = line.slice(at.range.start.character, at.range.end.character);
      let n = at.range.start.line; if (/^\s/.test(line)) while (n > 0 && !/^class /.test(lines[n])) n--;
      const cls = /^\s/.test(line) ? lines[n].match(/^class (\w+)/)?.[1] : '';
      return (await (words ??= explanations(exe, m)))[[name === 'builtins' ? '' : name, cls, word].filter(Boolean).join('.')] || '';
    }
    const ready = (async () => {
      exe = await realPython(m);
      if (done) throw new Error('stopped');
      c = fork(path.join(m.dir, 'pyright/dist/pyright-langserver.js'), ['--node-ipc'], { silent: true, cwd: m.dir, execArgv: ['--max-old-space-size=1536'], env: { HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, LANG: 'en_GB.UTF-8', PATH: '/nonexistent', ELECTRON_RUN_AS_NODE: '1', TINKER_PYTHON: exe || '' } });
      c.stdout.resume(); c.stderr.resume();
      const end = () => { if (done) return; done = true; for (const w of waiting.values()) w.no(new Error('stopped')); waiting.clear(); down(); };
      c.on('error', end); c.on('exit', end);
      c.on('message', msg => {
        if (msg.method && msg.id !== undefined) return post({ id: msg.id, result: msg.method === 'workspace/configuration' ? msg.params.items.map(i => i.section === 'python' ? settings() : i.section === 'pyright' ? { disableTaggedHints: true } : null) : null });
        if (msg.method === 'window/logMessage') { if (wide && /^Found \d+ source file/.test(msg.params.message)) { listed?.(); listed = null; } return; }
        if (msg.method === 'textDocument/publishDiagnostics') return problems(msg.params);
        const w = waiting.get(msg.id); if (w) { waiting.delete(msg.id); msg.error ? w.no(new Error(msg.error.message)) : w.ok(msg.result); }
      });
      const folder = pathToFileURL(root).href;
      await ask('initialize', { processId: process.pid, rootUri: folder, workspaceFolders: [{ uri: folder, name: 'project' }], capabilities: { workspace: { configuration: true, workspaceFolders: true }, textDocument: { publishDiagnostics: { versionSupport: true }, hover: { contentFormat: ['markdown'] }, completion: { completionItem: { documentationFormat: ['markdown'] } } } } });
      post({ method: 'initialized', params: {} });
      for (const [rel, d] of docs) if (d.lang === 'py') sync(rel, d);
    })();
    ready.catch(() => {});
    // Is this a value that could be one of several types, such as something out of a mixed dictionary? Then a missing method may well be there.
    async function mixed(rel, d, end) {
      let i = end; const t = d.text;
      while (i > 0 && /[\s\])]/.test(t[i - 1])) { if (/\s/.test(t[i - 1])) { i--; continue; } let deep = 0; do { i--; deep += /[\])]/.test(t[i]) ? 1 : /[[(]/.test(t[i]) ? -1 : 0; } while (i > 0 && deep > 0); }
      if (!i || !/\w/.test(t[i - 1])) return false;
      const r = await ask('textDocument/hover', { textDocument: { uri: url(rel) }, position: place(d.lines, i - 1) }).catch(() => null);
      return / \| /.test(fromMarkdown(r?.contents?.value || '').code.replace(/^[^]*?\) -> /, ''));
    }
    async function problems({ uri, version, diagnostics }) {
      const rel = path.relative(root, fileURLToPath(uri)), d = docs.get(rel); if (!d || version !== undefined && version !== null && version !== d.version) return;
      const names = [...docs.values()].filter(x => x.lang === 'py').flatMap(x => x.text.match(/^\s*class\s+\w+/gm) || []).map(s => s.trim().split(/\s+/)[1]), own = { test: n => names.includes(n) };
      const broken = new Set(), out = []; let open = false;
      for (const p of diagnostics.toSorted((x, y) => !!x.code - !!y.code || x.range.start.line - y.range.start.line || x.range.start.character - y.range.start.character)) {
        if (p.severity > 2) continue;
        const line = p.range.start.line; if (broken.has(line)) continue;       // one mistake in a line often causes several messages
        const spaces = /^Unexpected indent|^Unindent|^Inconsistent use/.test(p.message);
        if (!p.code) { if (open || broken.size && spaces) continue; broken.add(line); open = /was not closed/.test(p.message); }       // what follows an open bracket is only an echo of it
        let from = offset(d, p.range.start), to = offset(d, p.range.end);
        if (!d.text.slice(from, to).trim()) {       // a mark on nothing can't be seen
          if (spaces) to = Math.max(to, from + d.text.slice(from).match(/^\s*\S*/)[0].length); else { const at = d.text.slice(0, from).trimEnd().length; from = Math.max(0, at - (/[\udc00-\udfff]/.test(d.text[at - 1]) ? 2 : 1)); to = Math.max(at, 1); }
        }
        const plain = plainPython(p, d.text.slice(from, to), own, exe, d.text.slice(Math.max(0, from - 20), from));
        if (plain && (p.code === 'reportAttributeAccessIssue' && d.text[from - 1] === '.' && await mixed(rel, d, from - 1) || p.code === 'reportIndexIssue' && await mixed(rel, d, to))) continue;
        if (plain) out.push({ from, to, message: plain[0], severity: plain[1] });
      }
      if (docs.get(rel) === d) report(rel, d.version, out);
    }
    function sync(rel, d) {
      if (sent.get(rel) === d.version) return;
      const again = sent.has(rel); sent.set(rel, d.version);
      if (again) post({ method: 'textDocument/didChange', params: { textDocument: { uri: url(rel), version: d.version }, contentChanges: [{ text: d.text }] } });
      else post({ method: 'textDocument/didOpen', params: { textDocument: { uri: url(rel), languageId: 'python', version: d.version, text: d.text } } });
    }
    return {
      sync: (rel, d) => ready.then(() => sync(rel, d), () => {}),
      close: rel => ready.then(() => { if (sent.delete(rel)) post({ method: 'textDocument/didClose', params: { textDocument: { uri: url(rel) } } }); }, () => {}),
      changed: (rel, there) => ready.then(() => {
        // A changed file is simply read again. One that has come or gone changes what can be imported, which needs a fresh start.
        post({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: url(rel), type: 2 }] } });
        if (!there || !seen.has(rel)) post({ method: 'workspace/didChangeConfiguration', params: { settings: null } });
        there ? seen.add(rel) : seen.delete(rel);
      }, () => {}),
      async ask(op, rel, d, pos) {
        await ready; const at = { textDocument: { uri: url(rel) }, position: place(d.lines, pos) };
        if (op === 'complete') {
          const r = await ask('textDocument/completion', at), items = r?.items || r || [];
          const from = pos - d.text.slice(0, pos).match(/[\p{L}\p{N}_]*$/u)[0].length; owner = d.text[from - 1] === '.' ? { textDocument: at.textDocument, position: place(d.lines, Math.max(0, from - 2)) } : null;
          return { data: items, value: { from, items: items.map((i, n) => ({ n, label: i.label, type: KIND[i.kind] || 'text', boost: /^__/.test(i.label) ? -40 : /^_/.test(i.label) ? -20 : i.kind === 6 || i.kind === 5 ? 2 : 0 })) } };
        }
        if (op === 'hover') {
          const r = await ask('textDocument/hover', at), md = r?.contents?.value; if (!md) return { value: null };
          const about = fromMarkdown(md); if (/^[^\n]*: Unknown$/.test(about.code)) return { value: null };      // nothing worth saying
          if (!about.doc) about.doc = await builtIn(await ask('textDocument/definition', at).catch(() => null));
          return { value: { from: r.range ? offset(d, r.range.start) : pos, to: r.range ? offset(d, r.range.end) : pos, ...about } };
        }
        const r = [await ask('textDocument/definition', at)].flat().filter(Boolean)[0]; if (!r) return { value: null };
        const file = path.relative(root, fileURLToPath(r.uri));
        return { value: file.startsWith('..') || path.isAbsolute(file) || /(^|\/)(site-packages|\.venv|venv)\//.test(file) ? { outside: 'python' } : { path: file, line: r.range.start.line, ch: r.range.start.character } };
      },
      // Pyright only searches the files it was given, so for a moment it gets every one that mentions the name.
      async rename(rel, d, pos, to, others) {
        await ready; const at = { textDocument: { uri: url(rel) }, position: place(d.lines, pos) }, lent = [...others].filter(([k]) => !sent.has(k));
        if (wide) throw new Error('busy');
        const searched = widen([...new Set([...[...docs].filter(([, x]) => x.lang === 'py').map(([k]) => k), ...others.keys()])]);
        for (const [k, text] of lent) post({ method: 'textDocument/didOpen', params: { textDocument: { uri: url(k), languageId: 'python', version: 1, text } } });
        try {
          await searched; const r = await ask('textDocument/rename', { ...at, newName: to }); if (!r) return { problem: 'outside', about: '' };
          const all = new Map(); for (const [uri, edits] of [...Object.entries(r.changes || {}), ...(r.documentChanges || []).filter(c => c.edits).map(c => [c.textDocument.uri, c.edits])]) {
            const k = path.relative(root, fileURLToPath(uri)), text = docs.get(k)?.text ?? others.get(k); if (text === undefined) return { problem: 'outside', about: path.basename(k) };
            const doc = { text, lines: linesOf(text) }; all.set(k, [...all.get(k) || [], ...edits.map(e => ({ from: offset(doc, e.range.start), to: offset(doc, e.range.end), insert: e.newText }))]);
          }
          return { files: all };
        } finally { for (const [k] of lent) post({ method: 'textDocument/didClose', params: { textDocument: { uri: url(k) } } }); widen(null); }
      },
      async explain(item) {
        await ready; const about = fromMarkdown((await ask('completionItem/resolve', item))?.documentation?.value || ''); if (about.doc) return about;
        let on = ''; if (owner) { const what = fromMarkdown((await ask('textDocument/hover', owner).catch(() => null))?.contents?.value || '').code; on = (what.match(/^module (\w+)/) || what.match(/: (\w+)/) || [, '?'])[1] + '.'; }
        about.doc = (await (words ??= explanations(exe, m)))[on + item.label] || ''; return about;
      },
      stop() { done = true; for (const w of waiting.values()) w.no(new Error('stopped')); waiting.clear(); c?.kill(); },
    };
  }, lost);
}
// The program itself, not a small script that finds it: those need the PATH, which pyright is not given.
async function realPython(m) {
  const p = await m.tools.python(); if (!p) return null;
  const PATH = await m.tools.userPath();
  return new Promise(ok => execFile(p, ['-I', '-c', 'import sys; print(sys.executable)'], { timeout: 8000, cwd: m.dir, env: { ...process.env, PATH } }, (e, out) => ok(e ? null : String(out).trim() || null)));
}
const explanations = (exe, m) => new Promise(ok => { if (!exe) return ok({}); execFile(exe, ['-I', path.join(m.dir, 'python/docs.py')], { timeout: 8000, cwd: m.dir, maxBuffer: 4e6 }, (_e, out) => { try { ok(JSON.parse(out)); } catch { ok({}); } }); });
// Libraries in the project's own .venv are read, but the Python in there is never started: it came with the folder.
function venv(root) {
  const out = []; for (const v of ['.venv', 'venv']) try { for (const d of fs.readdirSync(path.join(root, v, 'lib'))) if (/^python3/.test(d)) out.push(path.join(root, v, 'lib', d, 'site-packages')); } catch {}
  return out;
}

/* ---------- Java ---------- */
function java(m, docs, report, lost, missing) {
  return keeper((down, retry) => {
    const root = m.root, waiting = new Map(); let id = 0, c = null, done = false, buffer = '';
    const kill = () => { try { c?.kill('SIGKILL'); } catch {} };
    const ask = q => new Promise((ok, no) => {
      const n = ++id, timer = setTimeout(kill, 25000); waiting.set(n, { ok, no, timer });
      c.stdin.write(JSON.stringify({ id: n, ...q }) + '\n');
    });
    const ready = (async () => {
      const home = await m.tools.jdk(); missing(!home); if (!home) retry();
      if (!home || done) throw new Error('no JDK');
      const env = { ...process.env }; for (const k of ['CLASSPATH', 'JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS']) delete env[k];
      c = spawn(path.join(home, 'bin/java'), ['-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-Xmx512m', '-Duser.language=en', '-Djava.awt.headless=true', path.join(m.dir, 'java/Check.java')], { cwd: m.dir, env, stdio: ['pipe', 'pipe', 'ignore'] });
      c.stdin.on('error', () => {}); c.stdout.setEncoding('utf8');
      await new Promise((ok, no) => {
        const end = () => { no(new Error('stopped')); if (done) return; done = true; for (const w of waiting.values()) { clearTimeout(w.timer); w.no(new Error('stopped')); } waiting.clear(); down(); };
        c.on('error', end); c.on('exit', end);
        c.stdout.on('data', s => {
          buffer += s;
          for (let i; (i = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(i + 1)) {
            let r; try { r = JSON.parse(buffer.slice(0, i)); } catch { continue; }
            if (r.ready) { ok(); continue; }
            const w = waiting.get(r.id); if (!w) continue; waiting.delete(r.id); clearTimeout(w.timer); r.error ? w.no(new Error(r.error)) : w.ok(r.value);
          }
        });
      });
    })();
    ready.catch(() => {});
    // Files that use JUnit get Tinker's copy of it, and can see the code they test even when that is in another folder.
    const base = rel => { const { text } = docs.get(rel), top = topOf(root, rel, packageOf(text)), junit = /\bimport\s+(static\s+)?(org\.junit|junit\.framework)\b/.test(text); return { root: top, ...(junit ? { more: sourcesFor(root, top).slice(1) } : {}), jars: [...(junit ? [path.join(m.dir, 'java/junit.jar')] : []), ...jars(root)], open: Object.fromEntries([...docs].filter(([, d]) => d.lang === 'java').map(([k, d]) => [path.join(root, k), d.text])) }; };
    let run = 0, asked = 0;
    const pause = t => new Promise(r => setTimeout(r, t));
    // The file being looked at comes first. The other open ones follow when there is a quiet moment, as a change here may matter there.
    async function check(active) {
      const mine = ++run; try { await ready; } catch { return; }
      const all = [...docs].filter(([, d]) => d.lang === 'java').map(([k]) => k);
      for (const [n, rel] of [...all.filter(k => k === active), ...all.filter(k => k !== active)].entries()) {
        if (n && active) await pause(n === 1 ? 500 : 60);
        while (asked) await pause(40);
        if (mine !== run) return;
        if (!docs.has(rel)) continue;
        const d = docs.get(rel), v = d.version, file = path.join(root, rel);
        try { const r = await ask({ op: 'check', units: [file], ...base(rel) }); if (docs.get(rel)?.version === v) report(rel, v, r[file]); } catch {}
      }
    }
    return {
      check, sync() {}, close() {},
      async ask(op, rel, d, pos) {
        await ready; asked++;
        try {
          const r = await ask({ op, file: path.join(root, rel), pos, ...base(rel) });
          if (op === 'complete') return { data: r.items, value: { ...r, items: r.items.map((i, n) => ({ ...i, n })) } };
          if (op === 'define' && r?.path) { const file = path.relative(root, r.path); return { value: file.startsWith('..') ? { outside: 'java' } : { path: file, line: r.line, ch: r.ch } }; }
          return { value: r };
        } finally { asked--; }
      },
      async rename(rel, d, pos, to, others, old) {
        await ready; asked++;
        try {
          const b = base(rel), full = k => path.join(root, k); for (const [k, text] of others) b.open[full(k)] = text;
          for (const k of others.keys()) { const top = topOf(root, k, packageOf(others.get(k))); if (top !== b.root && !(b.more ||= []).includes(top)) b.more.push(top); }
          const r = await ask({ op: 'rename', file: full(rel), pos, units: [...docs].filter(([, x]) => x.lang === 'java').map(([k]) => full(k)).concat([...others.keys()].map(full)), ...b }); if (!r) return { problem: 'unknown' };
          if (r.problem) return { problem: r.problem, about: r.problem === 'broken' ? path.relative(root, r.about) : r.about };
          const home = r.home && path.relative(root, r.home);
          return { files: new Map(Object.entries(r.places).map(([k, l]) => [path.relative(root, k), l.map(from => ({ from, to: from + old.length, insert: to }))])), ...(home && path.basename(home) === old + '.java' ? { file: [home, path.join(path.dirname(home), to + '.java')] } : {}) };
        } finally { asked--; }
      },
      async explain(i) { await ready; const code = [i.detail, ...(i.more || [])].filter(Boolean).slice(0, 6).map(d => d.startsWith('(') ? i.label + d : `${i.label} : ${d}`).join('\n'); return { code: i.type === 'class' || i.type === 'interface' || i.type === 'namespace' ? i.detail && i.detail !== 'package' ? i.detail + '.' + i.label : '' : code, doc: i.doc || (i.owner ? await ask({ op: 'doc', root: '/', open: {}, owner: i.owner, module: i.module, key: i.key }) : '') }; },
      stop() { done = true; for (const w of waiting.values()) { clearTimeout(w.timer); w.no(new Error('stopped')); } waiting.clear(); kill(); },
    };
  }, lost);
}

/* ---------- what the page can use ---------- */
export default m => {
  const docs = new Map();         // path in the folder -> { lang, text, version, lines }
  let active = null, lastItems = { list: [], who: null };
  const report = (rel, version, list) => m.send('problems', rel, version, list);
  const tell = (lang, state) => m.send('checkState', lang, state);
  const has = lang => [...docs.values()].some(d => d.lang === lang);
  const lost = lang => gone => { if (gone) tell(lang, 'stopped'); else setTimeout(() => { if (has(lang)) wake(lang); }, 500); };
  const helpers = {
    py: python(m, docs, report, lost('py')),
    java: java(m, docs, report, lost('java'), none => tell('java', none ? 'missing' : '')),
  };
  const wake = lang => { const h = helpers[lang].get(); if (lang === 'java') h?.check(active); return h; };
  const rest = () => { for (const l in helpers) helpers[l].idle(!has(l)); };
  const good = rel => { if (typeof rel !== 'string' || !langOf(rel)) throw new Error('Not a file to check.'); m.inside(rel); return rel; };
  function put(rel, version, text) {
    if (typeof text !== 'string' || !Number.isInteger(version)) throw new Error('Not text.');
    const was = docs.get(rel); if (was && was.version >= version) return was;
    const d = { lang: langOf(rel), text, version, lines: linesOf(text) }; docs.set(rel, d); return d;
  }
  const stopAll = () => { docs.clear(); active = null; lastItems = { list: [], who: null }; for (const h of Object.values(helpers)) h.fresh(); };
  return {
    menu: { Edit: [['Rename Everywhere…', 'F2', 'renameSymbol']], Go: [['Go to Definition', 'F12', 'definition'], ['Next Problem', 'F8', 'nextProblem']] },
    messages: {
      checkText(rel, version, text, on) { try { good(rel); } catch { return; } if (text.length > 1e6) return; active = on; const d = put(rel, version, text); wake(d.lang)?.sync(rel, d); rest(); },
      checkClose(rel) { const d = docs.get(rel); if (!d) return; docs.delete(rel); helpers[d.lang].running?.close(rel); rest(); },
      checkActive(rel) { active = rel; if (docs.get(rel)?.lang === 'java') wake('java'); },
    },
    api: {
      async checkAsk(op, rel, version, text, pos) {
        if (!['complete', 'hover', 'define'].includes(op) || !Number.isInteger(pos)) throw new Error('Not allowed.');
        good(rel); const had = docs.get(rel)?.version, d = put(rel, version, text), h = helpers[d.lang].get(); if (!h) return null;
        if (had !== d.version) h.sync(rel, d);
        const r = await h.ask(op, rel, d, Math.min(Math.max(pos, 0), text.length)).catch(() => null);
        if (r && op === 'complete') lastItems = { list: r.data, who: h };
        return r?.value ?? null;
      },
      // Works out a new name for something, everywhere it is used. Nothing is changed here: the page does that, in its own open files.
      async checkRename(rel, version, text, pos, to) {
        good(rel); if (!Number.isInteger(pos) || typeof to !== 'string' || to.length > 200) throw new Error('Not allowed.');
        const d = put(rel, version, text), h = helpers[d.lang].get(); if (!h) return { problem: 'helper' }; h.sync(rel, d);
        const W = '[\\p{L}\\p{N}_$]', word = w => new RegExp(`(?<!${W})${w.replaceAll('$', '\\$')}(?!${W})`, 'gu');
        let a = pos, b = pos; while (a > 0 && /[\p{L}\p{N}_$]/u.test(text[a - 1])) a--; while (b < text.length && /[\p{L}\p{N}_$]/u.test(text[b])) b++;
        const old = text.slice(a, b), others = new Map(); if (!old) return { problem: 'unknown' };
        for (const k of await m.walk()) {
          if (langOf(k) !== d.lang || docs.has(k)) continue; let t; try { t = (await fs.promises.readFile(path.join(m.root, k), 'utf8')).replace(/\r\n?/g, '\n'); } catch { continue; }
          if (t.length < 1e6 && word(old).test(t)) { others.set(k, t); if (others.size > 400) return { problem: 'many' }; }
        }
        let r; try { r = await h.rename(rel, d, a, to, others, old); } catch { return { problem: 'helper' }; }
        if (r.problem) return r;
        const code = t => t.replace(d.lang === 'py' ? /#.*|'''[^]*?'''|"""[^]*?"""|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g : /\/\/.*|\/\*[^]*?\*\/|"(?:\\.|[^"\\\n])*"/g, ' '), textOf = k => docs.get(k)?.text ?? others.get(k);
        let left = 0; for (const k of new Set([...others.keys(), ...[...docs].filter(([, x]) => x.lang === d.lang).map(([k]) => k)])) left += Math.max(0, (textOf(k).match(word(old)) || []).length - (r.files.get(k)?.length || 0));
        return { old, left, file: r.file, files: [...r.files].map(([k, edits]) => ({ path: k, edits })), clash: [...r.files.keys()].filter(k => word(to).test(code(textOf(k)))) };
      },
      async checkExplain(n, label) { const i = lastItems.list[n]; return i && i.label === label ? lastItems.who.explain(i).catch(() => null) : null; },
    },
    // A file that isn't open was changed by something else, so the open ones that use it need another look.
    changed(rel) {
      const lang = langOf(rel); if (!lang || docs.has(rel) || !has(lang)) return;
      if (lang === 'java') wake('java'); else helpers.py.running?.changed(rel, fs.existsSync(path.join(m.root, rel)));
    },
    folder: stopAll, quit: stopAll,
  };
};
