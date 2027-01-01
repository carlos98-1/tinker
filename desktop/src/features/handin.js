// Hand In as ZIP: a list of what goes in, to tick and untick, and what was left out with the reason. And the to-do list.
export default ctx => {
  const { el, call, say, attempt } = ctx, KEY = 'handin', TODOS = 'todos'; let refresh = null, look = null;
  const size = n => n === 1 ? '1 byte' : n < 1000 ? n + ' bytes' : n < 1e6 ? Math.round(n / 1000) + ' KB' : (n / 1e6).toFixed(1) + ' MB';

  const handin = attempt(async () => {
    await ctx.saveAll(); if (ctx.tabs.some(k => ctx.isDirty(k))) return say('Some files aren’t saved yet. Save them first, so the ZIP has your latest work.', true);
    if (ctx.docs.has(KEY)) { ctx.show(KEY); return refresh(); }
    const untick = new Set(), add = new Set(); let plan = { files: [], left: [] };
    const name = el('input', { type: 'text', className: 'z-name', aria: { label: 'Name of the ZIP' }, maxLength: 120 }), go = el('button', { className: 'primary', textContent: 'Save ZIP…' }), total = el('p', { className: 'z-total', role: 'status' }), ins = el('div', { className: 'z-list' }), outs = el('div', { className: 'z-list' }), head = el('h2', { textContent: 'Left out' }), done = el('p', { className: 'z-done', hidden: true });
    const chosen = () => [...plan.files.filter(f => !untick.has(f.path)), ...plan.left.filter(f => add.has(f.path))];
    const count = () => { const c = chosen(), n = c.reduce((a, f) => a + f.size, 0); total.textContent = `${c.length.toLocaleString('en-GB')} ${c.length === 1 ? 'file' : 'files'}, ${size(n)}` + (plan.more ? '. Only the first 5,000 files are listed.' : ''); go.disabled = !c.length; };
    const row = (f, set, on) => { const b = el('input', { type: 'checkbox', checked: on, onchange: () => { if (b.checked === (set === add)) set.add(f.path); else set.delete(f.path); count(); } }); return el('label', {}, b, el('span', { className: 'z-path', textContent: f.path }), el('span', { className: 'z-why', textContent: f.why || size(f.size) })); };
    refresh = attempt(async () => {
      plan = await call('handinList'); if (!name.value) name.value = plan.name; ins.replaceChildren(...plan.files.map(f => row(f, untick, !untick.has(f.path)))); if (!plan.files.length) ins.append(el('p', { className: 'z-why', textContent: 'There are no files here yet.' }));
      outs.replaceChildren(...plan.left.map(f => f.size === undefined ? el('div', { className: 'z-row' }, el('span', { className: 'z-path', textContent: f.path }), el('span', { className: 'z-why', textContent: f.why })) : row(f, add, add.has(f.path)))); head.hidden = !plan.left.length; count();
    });
    go.onclick = attempt(async () => {
      go.disabled = true; try {
        const secret = plan.left.filter(f => add.has(f.path) && f.why === 'may hold passwords'); if (secret.length && !await call('confirm', `Put ${secret[0].path} in the ZIP?`, 'It may hold passwords or keys. Whoever opens the ZIP can read them.', 'Put It In', true)) return;
        await ctx.saveAll(); const r = await call('handinSave', chosen().map(f => f.path), name.value); if (!r) return;
        done.replaceChildren(`Saved ${r.name} (${size(r.size)}). `, el('button', { className: 'small', textContent: 'Show it in Finder', onclick: () => call('handinShow') })); done.hidden = false; say(`Saved ${r.name}.`);
      } finally { count(); }
    });
    const node = el('div', { className: 'z' }, el('div', { className: 'z-in' }, el('h1', { textContent: 'Hand in as a ZIP' }), el('p', { className: 'z-why', textContent: 'Everything goes in one folder inside the ZIP. Many courses want your student number in the name.' }), el('div', { className: 'z-top' }, name, el('span', { textContent: '.zip' }), go), total, done, el('h2', { textContent: 'Going in' }), ins, head, outs));
    ctx.openPane(KEY, 'Hand in', 'Hand in', node, () => { refresh = null; }); await refresh(); name.focus(); name.select();
  });

  const todos = attempt(async () => {
    if (ctx.docs.has(TODOS)) { ctx.show(TODOS); return look(); }
    const list = el('div', { className: 'z-in' }); let turn = 0;
    look = attempt(async () => {
      const mine = ++turn, all = await call('todos'); if (mine !== turn) return; const by = new Map(); for (const t of all) by.set(t.path, [...(by.get(t.path) || []), t]);
      list.replaceChildren(el('h1', { textContent: 'To do' }), el('p', { className: 'z-why', textContent: all.length ? `${all.length} ${all.length === 1 ? 'thing' : 'things'} to do. Click one to go there.` : 'Nothing to do. Write a comment such as “# TODO: test with an empty list” and it appears here.' }),
        ...[...by].flatMap(([path, l]) => [el('h2', { textContent: path }), el('div', { className: 'z-todo' }, ...l.map(t => el('button', { onclick: () => ctx.open(path, t.line || undefined) }, el('b', { className: t.kind === 'FIXME' ? 'fix' : '', textContent: t.kind === 'FIXME' ? 'Fix' : 'To do' }), el('span', { textContent: t.text || '(no words)' }), el('i', { textContent: t.line ? `line ${t.line}` : '' }))))]));
    });
    ctx.openPane(TODOS, 'To do', 'To do', el('div', { className: 'z' }, list), () => { look = null; }); await look();
  });
  return { commands: { handin, todos }, names: [['Hand In as ZIP…', 'handin'], ['To-Do List', 'todos']], needsFolder: ['handin', 'todos'],
    on: { show: k => { if (k === KEY) refresh?.(); if (k === TODOS) look?.(); }, saved: () => { look?.(); } } };
};
