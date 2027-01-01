// Rename Everywhere: gives a variable, function, method or class a new name in every file that uses it.
import { isolateHistory } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';

const WORDS = {
  py: new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield self cls'.split(' ')),
  java: new Set('abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null var'.split(' ')),
};
const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default ctx => {
  const lang = k => { const d = ctx.docs.get(k); return d && !d.diff && !d.clash && /\.py$/i.test(d.path) ? 'py' : d && !d.diff && !d.clash && /\.java$/i.test(d.path) ? 'java' : ''; };
  const WHY = {
    unknown: () => 'Put the cursor on a name first, such as a variable or a method.', helper: l => l === 'java' ? 'Tinker needs Java on this Mac for this.' : 'The checker isn’t answering. Try again in a moment.',
    broken: (l, a) => `Fix the mistake in ${ctx.base(a)} first, so Tinker can read it.`, main: () => 'Java looks for a method called main to start your program, so it has to keep that name.',
    package: () => 'This is a folder’s name. Rename the folder in the file list instead.', many: () => 'Too many files use this name.',
    outside: (l, a) => `This name comes ${a ? 'from ' + a.split('.').pop() : `with ${l === 'java' ? 'Java' : 'Python'} or a library, or is a file`}, so it can’t be changed here.`,
  };
  let busy = false; const rename = ctx.attempt(async () => { if (busy) return; busy = true; try { await go(); } finally { busy = false; } });
  async function go() {
    const k = ctx.active, l = k && lang(k); if (!l) return ctx.say('Rename Everywhere works in Python and Java files.');
    const s = ctx.editor.view.state, pos = s.selection.main.head, line = s.doc.lineAt(pos), at = pos - line.from, before = line.text.slice(0, at).match(/[\p{L}\p{N}_$]*$/u)[0], old = before + line.text.slice(at).match(/^[\p{L}\p{N}_$]*/u)[0], place = pos - before.length;
    if (!old || /^\d/.test(old) || /Comment|String$|^String/.test(syntaxTree(s).resolveInner(place, 1).name)) return ctx.say(WHY.unknown());
    if (WORDS[l].has(old)) return ctx.say(`"${old}" is part of ${l === 'java' ? 'Java' : 'Python'} itself, so it can’t be renamed.`);
    const check = n => n === old ? 'That is already its name.' : !/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(n) || l === 'py' && n.includes('$') ? 'A name is made of letters, digits and _, and can’t start with a digit.' : WORDS[l].has(n) ? `"${n}" already means something in ${l === 'java' ? 'Java' : 'Python'}.` : '';
    const r = await ctx.ask({ title: `Rename ${old}`, text: 'Changes it in every file that uses it.', fields: [{ label: 'New name', value: old }], yes: 'Rename', check }); if (!r) return;
    const to = r[0]; if (ctx.active !== k || ctx.stateOf(k).doc !== s.doc) return ctx.say('The file changed in the meantime, so nothing was renamed.', true);
    ctx.say(`Renaming ${old}…`); const plan = await ctx.planRename(place, to);
    if (!plan || plan.problem) return ctx.say((WHY[plan?.problem] || WHY.helper)(l, plan?.about || ''), plan?.problem !== 'unknown');
    if (plan.clash.length && !await ctx.call('confirm', `${to} is already used in ${ctx.base(plan.clash[0])}`, `If it means something else there, the two will get mixed up. Renaming ${old} back won’t separate them.`, 'Rename anyway', true)) return ctx.say('Nothing was renamed.');
    const lent = []; for (const f of plan.files) if (!ctx.docs.has(f.path)) { await ctx.load(f.path); lent.push(f.path); }
    try {
      // Everything is checked before anything is changed.
      for (const f of plan.files) { const { doc } = ctx.stateOf(f.path); if (f.edits.some(e => doc.sliceString(e.from, e.to) !== old)) return ctx.say('A file changed in the meantime, so nothing was renamed. Try again.', true); }
      let places = 0; const unsaved = [], failed = [];
      for (const f of plan.files) {
        const d = ctx.docs.get(f.path), was = ctx.isDirty(f.path), spec = { changes: f.edits, annotations: isolateHistory.of('full'), userEvent: 'input.rename' }; places += f.edits.length;
        if (f.path === ctx.active) ctx.editor.view.dispatch(spec); else d.state = ctx.stateOf(f.path).update(spec).state;
        d.dirty = ctx.textOf(f.path) !== d.saved;
        if (was) unsaved.push(f.path); else if (!await ctx.save(f.path)) failed.push(f.path);
      }
      ctx.drawTabs();
      if (failed.length) return ctx.say(`${ctx.base(failed[0])} couldn’t be saved, so it still says ${old}.`, true);
      const home = plan.file && !plan.file.some(p => unsaved.includes(p)) ? plan.file : null; if (home) { await ctx.move(...home); }
      ctx.recheck();
      ctx.say(`Renamed ${old} to ${to}: ${count(places, 'place')} in ${count(plan.files.length, 'file')}.${home ? ` The file is now ${ctx.base(home[1])}.` : ''}${unsaved.length ? ` ${unsaved.map(ctx.base).join(', ')} had unsaved work, so save when you’re ready.` : ''}${plan.left ? ` ${old} also appears in ${count(plan.left, 'other place')}, such as comments or other things with that name. Those were left alone.` : ''}`);
    } finally { for (const p of lent) if (!ctx.tabs.includes(p)) ctx.docs.delete(p); }
  }
  return { commands: { renameSymbol: rename }, names: [['Rename Everywhere', 'renameSymbol', 'F2']], needsFolder: ['renameSymbol'] };
};
