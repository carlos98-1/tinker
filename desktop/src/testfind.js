// Finds the tests in Python and Java files by reading them, so nothing of the student's is run just to list tests.
// Used by both halves of the tests feature: the page for the marks beside the code, main/tests.js for the whole folder.
import { parser as javaParser } from '@lezer/java';
import { parser as pythonParser } from '@lezer/python';

export const langOf = path => /\.py$/i.test(path) ? 'py' : /\.java$/i.test(path) ? 'java' : '';
const base = p => p.split('/').pop(), dirOf = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
const JAVA_TESTS = new Set(['Test', 'ParameterizedTest', 'RepeatedTest', 'TestFactory', 'TestTemplate']);
const TESTY = /^tests?([_.]|$)|_tests?\.py$/i;       // the file names pytest looks in, and "tests.py"
const MAYBE = { py: /\btest|TestCase/i, java: /junit|test/i };

// { lang, pytest, pkg, junit, groups: [{ cls, line, from, to, abstract, bases, tests: [{ name, line, from, to }] }] }. `cls` is "Outer.Inner", or "" for functions on their own.
export function findTests(path, text) {
  const lang = langOf(path), out = { lang, groups: [] };
  if (!lang || text.length > 4e5 || !MAYBE[lang].test(text)) return out;
  const starts = [0]; for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  const lineAt = pos => { let a = 0, b = starts.length - 1; while (a < b) { const c = (a + b + 1) >> 1; if (starts[c] <= pos) a = c; else b = c - 1; } return a + 1; };
  const str = n => n ? text.slice(n.from, n.to) : '', last = s => s.replace(/<[^]*$/, '').trim().split('.').pop();
  const top = (lang === 'java' ? javaParser : pythonParser).parse(text).topNode;
  if (lang === 'java') {
    out.pkg = str(top.getChild('PackageDeclaration')?.firstChild?.nextSibling).replace(/\s/g, ''); out.junit = /\bimport\s+(static\s+)?(org\.junit|junit\.framework)\b/.test(text);
    const type = (n, outer) => {
      const name = n.getChild('Definition'), body = n.getChild('ClassBody') || n.getChild('InterfaceBody') || n.getChild('RecordBody'); if (!name || !body) return;
      const cls = (outer ? outer + '.' : '') + str(name), mods = n.getChild('Modifiers'), face = n.name === 'InterfaceDeclaration';
      const bases = [...str(n.getChild('Superclass')).replace(/^extends\s/, '').split('\0'), ...str(n.getChild('SuperInterfaces') || n.getChild('ExtendsInterfaces')).replace(/^(implements|extends)\s/, '').replace(/<[^<>]*>/g, '').split(',')].map(last).filter(Boolean);
      const group = { cls, line: lineAt(name.from), from: lineAt(n.from), to: lineAt(n.to), abstract: face || !!mods?.getChild('abstract'), bases, tests: [] }; out.groups.push(group);
      for (let m = body.firstChild; m; m = m.nextSibling) {
        if (/^(Class|Interface|Record)Declaration$/.test(m.name)) { type(m, cls); continue; }
        const id = m.name === 'MethodDeclaration' && m.getChild('Definition'); if (!id) continue;
        const notes = [...(m.getChild('Modifiers')?.getChildren('MarkerAnnotation') || []), ...(m.getChild('Modifiers')?.getChildren('Annotation') || [])].map(a => last(str(a.getChild('ScopedIdentifier') || a.getChild('Identifier'))));
        const old = /^test/.test(str(id)) && !!m.getChild('void');        // counts only when the class turns out to be a JUnit 3 TestCase
        if (notes.some(a => JAVA_TESTS.has(a)) || old) group.tests.push({ name: str(id), line: lineAt(id.from), from: lineAt(m.from), to: lineAt(m.to), ...(notes.some(a => JAVA_TESTS.has(a)) ? {} : { old: true }) });
      }
    };
    for (let n = top.firstChild; n; n = n.nextSibling) if (/^(Class|Interface|Record)Declaration$/.test(n.name)) type(n, '');
    return out;
  }
  const usesPytest = /^[ \t]*(import|from)\s+pytest\b/m.test(text), testy = usesPytest || TESTY.test(base(path)), own = { cls: '', line: 1, bases: [], tests: [] };
  const end = n => lineAt(n.from + str(n).trimEnd().length);       // a block takes the empty lines after it as well
  const walk = (n, group, outer) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      const d = c.name === 'DecoratedStatement' ? c.getChild('FunctionDefinition') || c.getChild('ClassDefinition') : c, id = d?.getChild('VariableName');
      if (d?.name === 'FunctionDefinition' && id) { if (/^test/.test(str(id))) group.tests.push({ name: str(id), line: lineAt(id.from), from: lineAt(c.from), to: end(c) }); else if (str(id) === '__init__') group.init = true; }
      else if (d?.name === 'ClassDefinition' && id) {
        const args = d.getChild('ArgList'), bases = [], g = { cls: (outer ? outer + '.' : '') + str(id), line: lineAt(id.from), from: lineAt(c.from), to: end(c), bases, tests: [] };
        for (let a = args?.firstChild; a; a = a.nextSibling) if (/^(VariableName|MemberExpression)$/.test(a.name) && a.nextSibling?.name !== 'AssignOp' && a.prevSibling?.name !== 'AssignOp') bases.push(last(str(a)));
        out.groups.push(g); walk(d.getChild('Body'), g, g.cls);
      } else if (/^(If|Try|With)Statement$/.test(c.name)) for (const b of c.getChildren('Body')) walk(b, group, outer);
    }
  };
  walk(top, own, ''); if (own.tests.length) out.groups.unshift(own);
  out.testy = testy; out.usesPytest = usesPytest; return out;
}

// Works out what can really be run, including tests a class takes over from another one. `files`: Map of path -> what findTests gave.
// Returns [{ path, lang, pytest, pkg, groups: [{ cls, line, tests: [{ name, line, path? }] }] }], leaving out files without tests.
export function runnable(files) {
  const named = new Map(); for (const [path, f] of files) for (const g of f.groups) { const k = f.lang + g.cls.split('.').pop(); if (!named.has(k)) named.set(k, []); named.get(k).push({ path, g }); }
  const parents = (path, f, g) => g.bases.map(b => { const l = (named.get(f.lang + b) || []).filter(x => x.g !== g); return l.find(x => x.path === path) || l.find(x => dirOf(x.path) === dirOf(path)) || l[0] || { name: b }; });
  const line = (path, f, g, seen = new Set()) => {      // the class itself, then everything it builds on
    if (seen.has(g)) return []; seen.add(g);
    return [{ path, g }, ...parents(path, f, g).flatMap(p => p.g ? line(p.path, files.get(p.path), p.g, seen) : [p])];
  };
  const out = [];
  for (const [path, f] of files) {
    let pytest = f.lang === 'py' && f.usesPytest; const groups = [];
    for (const g of f.groups) {
      const all = line(path, f, g), known = all.filter(x => x.g), ends = all.filter(x => x.name).map(x => x.name), unit = ends.some(n => /TestCase$/.test(n)); let tests = [];
      if (f.lang === 'py') { if (g.cls && !unit) { if (!f.testy || !/^Test/.test(g.cls.split('.').pop()) || known.some(x => x.g.init)) continue; } else if (!g.cls && !f.testy) continue; }
      if (g.abstract) continue;
      const had = new Set(); for (const x of known) for (const t of x.g.tests) if ((!t.old || unit) && !had.has(t.name)) { had.add(t.name); tests.push({ name: t.name, line: t.line, ...(x.path === path ? {} : { path: x.path }) }); }
      if (f.lang === 'py' && !unit && tests.length) pytest = true;
      groups.push({ cls: g.cls, line: g.line, tests, ...(unit ? { unit } : {}) });
    }
    const real = groups.filter(g => g.tests.length || groups.some(o => o.tests.length && o.cls.startsWith(g.cls + '.') && g.cls));
    if (real.length) out.push({ path, lang: f.lang, pytest, pkg: f.pkg || '', groups: real });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
}
