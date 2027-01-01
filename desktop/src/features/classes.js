// Class Diagram: reads the Java and Python classes in the project and draws them the UML way.
import { javaLanguage } from '@codemirror/lang-java';
import { pythonLanguage } from '@codemirror/lang-python';
import { diagram } from './diagram.js';

const MOST = 60, FILES = 400, short = (s, n = 64) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const kids = n => { const l = []; for (let c = n.firstChild; c; c = c.nextSibling) l.push(c); return l; };
const inside = (n, names, out = []) => { for (const c of kids(n)) { if (names.includes(c.name)) out.push(c); inside(c, names, out); } return out; };

export function javaClasses(text) {
  const out = [], say = n => n ? text.slice(n.from, n.to) : '', KIND = { ClassDeclaration: 'class', InterfaceDeclaration: 'interface', EnumDeclaration: 'enumeration', RecordDeclaration: 'record', AnnotationTypeDeclaration: '' };
  const TYPES = ['PrimitiveType', 'TypeName', 'GenericType', 'ArrayType', 'ScopedTypeName', 'void'], names = n => n.name === 'TypeName' ? [say(n)] : n.name === 'ScopedTypeName' ? [say(n).split('.').pop()] : inside(n, ['TypeName']).map(say);
  (function look(node, outer) {
    for (const n of kids(node)) {
      if (!KIND[n.name]) { if (['ClassBody', 'InterfaceBody', 'EnumBody', 'EnumBodyDeclarations', 'RecordBody'].includes(n.name)) look(n, outer); continue; }
      const c = { name: (outer ? outer + '.' : '') + say(n.getChild('Definition')), kind: KIND[n.name], fields: [], methods: [], parents: [], promises: [], uses: [], line: text.slice(0, n.from).split('\n').length }; out.push(c);
      const words = x => say(x.getChild('Modifiers')).replace(/@\w+(\([^)]*\))?/g, ' ').split(/\s+/), sees = (w, inFace) => w.includes('private') ? '-' : w.includes('protected') ? '#' : w.includes('public') || inFace ? '+' : '~';
      if (c.kind === 'class' && words(n).includes('abstract')) c.kind = 'abstract';
      const face = c.kind === 'interface', first = l => l.map(t => t.name === 'GenericType' ? names(t)[0] : names(t).at(-1)).filter(Boolean), list = x => x ? kids(x).flatMap(k => k.name === 'InterfaceTypeList' ? kids(k) : [k]).filter(k => TYPES.includes(k.name)) : [];
      c.parents = first(list(n.getChild('Superclass'))); c.promises = first(list(n.getChild('SuperInterfaces'))); if (face) c.parents = first(list(n.getChild('ExtendsInterfaces')));
      for (const r of kids(n.getChild('RecordHeader') || n).filter(x => x.name === 'RecordComponent')) { const t = kids(r).find(x => TYPES.includes(x.name)); c.fields.push({ text: `- ${say(r.getChild('Definition'))}: ${say(t)}` }); if (t) c.uses.push(...names(t)); }
      const body = kids(n).find(x => /Body$/.test(x.name)), parts = body ? kids(body).flatMap(x => x.name === 'EnumBodyDeclarations' ? kids(x) : [x]) : [];
      for (const x of parts) {
        const w = words(x), type = kids(x).find(k => TYPES.includes(k.name));
        if (x.name === 'EnumConstant') c.fields.push({ text: say(x.getChild('Definition')) });
        else if (x.name === 'FieldDeclaration' || x.name === 'ConstantDeclaration') { for (const v of x.getChildren('VariableDeclarator')) c.fields.push({ text: short(`${sees(w, face)} ${say(v.getChild('Definition'))}: ${say(type)}${v.getChildren('Dimension').map(say).join('')}`), under: face || w.includes('static') }); if (type) c.uses.push(...names(type)); }
        else if (x.name === 'MethodDeclaration' || x.name === 'ConstructorDeclaration') {
          const params = kids(x.getChild('FormalParameters') || x).filter(p => /^(Formal|Spread)Parameter$/.test(p.name)).map(p => { const t = kids(p).find(k => TYPES.includes(k.name)), d = p.getChild('Definition') || p.getChild('VariableDeclarator'); return `${say(d)}: ${say(t)}${p.name === 'SpreadParameter' ? '...' : ''}`; });
          c.methods.push({ text: short(`${sees(w, face)} ${say(x.getChild('Definition'))}(${params.join(', ')})${type ? ': ' + say(type) : ''}`), under: w.includes('static'), slant: w.includes('abstract') || face && !x.getChild('Block') });
        }
      }
      if (body) look(body, c.name);
    }
  })(javaLanguage.parser.parse(text).topNode, '');
  return out;
}

export function pythonClasses(text) {
  const out = [], say = n => n ? text.slice(n.from, n.to) : '', sees = s => /^__.*__$/.test(s) ? '+' : s.startsWith('__') ? '-' : s.startsWith('_') ? '#' : '+';
  const typeOf = n => n ? say(n).replace(/^\s*(:|->)\s*/, '').replace(/^(['"])(.*)\1$/, '$2') : '', words = s => s.match(/[A-Za-z_]\w*/g) || [];
  const guess = (v, params) => { const s = say(v); return !v ? '' : v.name === 'String' || v.name === 'FormatString' ? 'str' : v.name === 'Number' ? /^\d+$/.test(s) ? 'int' : 'float' : v.name === 'Boolean' ? 'bool' : /^(Array|ArrayComprehension)/.test(v.name) ? 'list' : /^Dictionary/.test(v.name) ? 'dict' : /^Set/.test(v.name) ? 'set' : v.name === 'TupleExpression' ? 'tuple' : v.name === 'CallExpression' && /^[\w.]+\(/.test(s) ? (x => /^([A-Z]\w*|list|dict|set|int|str|float|tuple)$/.test(x) ? x : '')(s.match(/^[\w.]+/)[0].split('.').pop()) : v.name === 'VariableName' ? params?.get(s) || '' : ''; };
  const bare = n => n.name === 'DecoratedStatement' ? [kids(n).find(x => /Definition$/.test(x.name)), n.getChildren('Decorator').map(d => say(d).trim())] : [n, []];
  (function look(node, outer) {
    for (const raw of kids(node)) {
      const [n, marks] = bare(raw); if (!n) continue;
      if (n.name !== 'ClassDefinition') { if (/^(IfStatement|TryStatement|Body)$/.test(n.name)) look(n, outer); continue; }
      const c = { name: (outer ? outer + '.' : '') + say(n.getChild('VariableName')), kind: 'class', fields: [], methods: [], parents: [], promises: [], uses: [], line: text.slice(0, n.from).split('\n').length }, had = new Map(); out.push(c);
      const args = kids(n.getChild('ArgList') || n.getChild('Body') || n); if (n.getChild('ArgList')) args.forEach((a, i) => { if (/^(VariableName|MemberExpression)$/.test(a.name) && args[i + 1]?.name !== 'AssignOp' && args[i - 1]?.name !== 'AssignOp') c.parents.push(say(a).split('.').pop()); else if (a.name === 'CallExpression' || a.name === 'MemberExpression') c.parents.push(say(a).split(/[[(]/)[0]); });
      if (c.parents.some(p => /^(Int|Str)?(Enum|Flag)$/.test(p))) c.kind = 'enumeration'; if (/metaclass\s*=\s*(abc\.)?ABCMeta/.test(say(n.getChild('ArgList'))) || c.parents.includes('ABC')) c.kind = 'abstract'; if (c.parents.includes('Protocol')) c.kind = 'interface';
      const field = (name, type, under) => { const f = had.get(name); if (f) { if (!f.type && type) f.type = type; return; } const x = { name, type, under }; had.set(name, x); };
      const body = n.getChild('Body'); if (!body) continue;
      for (const raw2 of kids(body)) {
        const [x, decor] = bare(raw2); if (!x) continue;
        if (x.name === 'AssignStatement') { const l = kids(x); if (l[0]?.name === 'VariableName') field(say(l[0]), typeOf(x.getChild('TypeDef')) || guess(l.at(-1)), c.kind !== 'enumeration' && !x.getChild('TypeDef')); continue; }
        if (x.name !== 'FunctionDefinition') continue;
        const name = say(x.getChild('VariableName')), list = [], types = new Map(); let star = '', last = null, still = decor.some(d => /^@(staticmethod|classmethod)/.test(d));
        for (const p of kids(x.getChild('ParamList') || x)) { if (p.name === '*' || p.name === '**') star = p.name; else if (p.name === 'VariableName' && !(last && last.eq)) { last = { name: star + say(p), type: '' }; list.push(last); star = ''; } else if (p.name === 'TypeDef' && last) { last.type = typeOf(p); types.set(last.name, last.type); } else if (p.name === 'AssignOp' && last) last.eq = true; else if (p.name === ',') last = null; }
        if (!decor.includes('@staticmethod')) list.shift();
        const gives = typeOf(x.getChild('TypeDef')); if (decor.some(d => /^@\w+\.(setter|deleter)/.test(d))) continue;
        if (decor.some(d => /^@(functools\.)?(cached_)?property/.test(d))) field(name, gives, false);
        else c.methods.push({ text: short(`${sees(name)} ${name}(${list.map(p => p.name + (p.type ? ': ' + p.type : '')).join(', ')})${gives && gives !== 'None' ? ': ' + gives : ''}`), under: still, slant: decor.some(d => /abstractmethod/.test(d)) });
        const me = say(kids(x.getChild('ParamList') || x).find(p => p.name === 'VariableName')) || 'self';
        for (const a of inside(x.getChild('Body') || x, ['AssignStatement'])) { const l = kids(a), t = l[0]; if (t?.name === 'MemberExpression' && new RegExp(`^${me}\\.\\w+$`).test(say(t))) field(say(t).split('.')[1], typeOf(a.getChild('TypeDef')) || guess(l.at(-1), types), false); }
      }
      c.fields = [...had.values()].map(f => ({ text: c.kind === 'enumeration' ? f.name : short(`${sees(f.name)} ${f.name}${f.type ? ': ' + f.type : ''}`), under: f.under })); c.uses = [...had.values()].flatMap(f => words(f.type || '')); look(body, c.name);
    }
  })(pythonLanguage.parser.parse(text).topNode, '');
  return out;
}

export default ctx => {
  const { el, call, say, attempt } = ctx, KEY = 'classes'; let refresh = null;
  const go = attempt(async () => {
    if (ctx.docs.has(KEY)) { ctx.show(KEY); return refresh(); }
    const from = ctx.cur()?.path, start = from && /\.(java|py)$/i.test(from) ? from : null;
    const pic = diagram(ctx, { name: ctx.base(ctx.folder) + ' classes', label: 'Class diagram', down: true, onopen: id => { const c = shown.get(id); if (c) ctx.open(c.path, c.line); } }); let shown = new Map();
    const which = el('select', { aria: { label: 'Which classes' }, onchange: () => refresh() }, el('option', { value: '', textContent: 'The whole project' }), ...(start ? [el('option', { value: start, textContent: `Only ${ctx.base(start)}` })] : [])), fields = el('input', { type: 'checkbox', checked: true, onchange: () => refresh() }), methods = el('input', { type: 'checkbox', checked: true, onchange: () => refresh() }), note = el('span', { className: 'dg-tip', aria: { role: 'status' } });
    const node = el('div', { className: 'dg-pane' }, el('div', { className: 'dg-bar' }, which, el('label', {}, fields, ' Fields'), el('label', {}, methods, ' Methods'), note), pic.node);
    let turn = 0; refresh = attempt(async () => {
      const mine = ++turn, files = which.value ? [which.value] : (await call('walk')).filter(f => /\.(java|py)$/i.test(f) && !/(^|\/)(venv|env|build|out|target|dist|__pycache__)\//.test(f)).slice(0, FILES), all = [];
      await Promise.all(files.map(async (path, at) => { const text = ctx.docs.has(path) ? ctx.textOf(path) : (await call('read', path).catch(() => null))?.text; if (text === undefined) return; for (const c of (/\.java$/i.test(path) ? javaClasses : pythonClasses)(text.replace(/\r\n?/g, '\n'))) all.push({ ...c, path, at, id: path + '#' + c.name }); }));
      if (mine !== turn) return; all.sort((a, b) => a.at - b.at || a.line - b.line);
      const some = all.slice(0, MOST), by = new Map(); for (const c of some) { const k = c.name.split('.').pop(); by.set(k, [...(by.get(k) || []), c]); }
      const find = (name, c) => { const l = (by.get(name) || []).filter(x => ctx.ext(x.path) === ctx.ext(c.path)), dir = ctx.dirOf(c.path); return l.find(x => x.path === c.path) || l.find(x => ctx.dirOf(x.path) === dir) || l[0]; }, links = [];
      for (const c of some) {
        const done = new Set([c.id]); for (const [l, dashed] of [[c.parents, false], [c.promises, true]]) for (const n of l) { const to = find(n, c); if (to && !done.has(to.id)) { done.add(to.id); links.push({ from: c.id, to: to.id, ends: ['', 'parent'], dashed: dashed || to.kind === 'interface' && c.kind !== 'interface' }); } }
        for (const n of c.uses) { const to = find(n, c); if (to && !done.has(to.id)) { done.add(to.id); links.push({ from: c.id, to: to.id, ends: ['', 'arrow'] }); } else if (to === c && !done.has('me')) { done.add('me'); links.push({ from: c.id, to: c.id, ends: ['', 'arrow'] }); } }
      }
      shown = new Map(some.map(c => [c.id, c]));
      pic.update(some.map(c => { const f = fields.checked ? c.fields : [], m = methods.checked ? c.methods : []; return { id: c.id, title: c.name, kind: ['interface', 'enumeration', 'record', 'abstract'].includes(c.kind) ? `«${c.kind}»` : '', slant: c.kind === 'abstract', rows: [...f, ...m.map((x, i) => i || !f.length ? x : { ...x, line: true })] }; }), links);
      note.textContent = !all.length ? 'There are no Java or Python classes here yet.' : all.length > MOST ? `The first ${MOST} of ${all.length} classes.` : `${all.length} ${all.length === 1 ? 'class' : 'classes'}. Double-click one to open it.`;
    });
    ctx.openPane(KEY, 'Class diagram', 'Class diagram', node, () => { refresh = null; }); await refresh();
  });
  return { commands: { classes: go }, names: [['Class Diagram', 'classes', '']], needsFolder: ['classes'], on: { saved() { if (refresh && ctx.docs.has(KEY)) refresh(); } } };
};
