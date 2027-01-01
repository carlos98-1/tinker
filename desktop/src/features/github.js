// GitHub without the terminal: signing in, copying a project, putting one online, pulling, pushing, and who did what.
import { ago, gitSays, inWords } from '../gitwords.js';
export default ctx => {
  const { $, el, call, say, base } = ctx;
  const act = (text, onclick, className = 'small') => el('button', { type: 'button', className, textContent: text, onclick });
  // A window with a title, that remembers nothing and closes with Escape.
  function box(id, name) {
    const title = el('h2', { textContent: name }), body = el('div', { className: 'gh-body' }), d = el('dialog', { id, className: 'gh', aria: { label: name } }, title, body);
    document.body.append(d); return { d, title, body, open() { if (!d.open) d.showModal(); }, close: () => d.close() };
  }
  const trouble = () => el('p', { className: 'gh-bad', hidden: true, aria: { role: 'alert' } });
  const tell = (p, text) => { p.textContent = text || ''; p.hidden = !text; };
  // Runs something for a window: its buttons wait, and a problem is told there.
  async function working(b, bad, text, fn) {
    const was = b.textContent; tell(bad, ''); b.disabled = true; if (text) b.textContent = text;
    try { return await fn(); } catch (e) { if (e.message !== 'STOPPED') tell(bad, inWords(e.message)); if (/^SIGN_IN/.test(e.message)) account(); } finally { b.disabled = false; b.textContent = was; }
  }

  /* ---------- signing in ---------- */
  const sign = box('gh-account', 'GitHub'); let who = {}, after = null, turn = 0;
  sign.d.onclose = () => { turn++; call('githubCodeStop'); const f = after; after = null; if (who.login && !who.expired) f?.(); };
  async function account(then) {
    after = then || after; if (sign.d.open) return; const mine = ++turn;
    sign.body.replaceChildren(el('p', { textContent: 'Looking for your sign-in…', aria: { role: 'status' } })); sign.open();
    try { who = await call('githubState', 'verify'); } catch (e) { who = {}; }
    if (mine === turn && sign.d.open) drawAccount();
  }
  function signedIn(state) { who = state; say(`Signed in to GitHub as ${who.login}.`); if (after) sign.close(); else drawAccount(); ctx.refreshGit(); }
  function drawAccount() {
    const bad = trouble(), close = act('Close', sign.close), out = [];
    if (who.login && !who.expired) {
      out.push(el('p', { className: 'gh-who' }, 'You are signed in as ', el('b', { textContent: who.login }), who.name && who.name !== who.login ? ` (${who.name}).` : '.'));
      if (who.until) out.push(el('p', { textContent: `This sign-in works until ${new Date(who.until).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}. After that, make a new token.` }));
      if (!who.stored) out.push(el('p', { textContent: 'Git on this computer already had this sign-in, so Tinker uses it and leaves it alone.' }));
      const leave = act('Sign out…', async () => {
        if (!await call('confirm', 'Sign out of GitHub?', 'Your projects stay on this Mac. You can’t pull or push private ones until you sign in again. Git in the terminal is signed out too.', 'Sign out')) return;
        await working(leave, bad, 'Signing out…', async () => { who = await call('githubSignOut'); drawAccount(); ctx.refreshGit(); say('Signed out of GitHub.'); });
      });
      sign.body.replaceChildren(...out, bad, el('div', { className: 'row end' }, ...(who.stored ? [leave] : [act('Use another account', () => { who = {}; drawAccount(); })]), close)); close.focus(); return;
    }
    if (who.expired) out.push(el('p', { className: 'gh-bad', textContent: 'Your sign-in has run out or was cancelled on GitHub. Sign in again.' }));
    const token = el('input', { type: 'password', autocomplete: 'off', spellcheck: false, aria: { label: 'Token' } }), everywhere = el('input', { type: 'checkbox' }), yes = el('button', { className: 'primary', textContent: 'Sign in' });
    if (who.device) out.push(el('p', { textContent: 'Tinker shows you a short code, and you type it on GitHub’s own page.' }), act('Sign in with your browser', e => byCode(e.currentTarget, bad), 'primary'), el('h3', { textContent: 'Or use a token' }));
    else out.push(el('p', { textContent: 'You sign in with a token: a long password that GitHub makes just for Tinker.' }));
    out.push(el('ol', {}, el('li', {}, act('Open GitHub’s token page', () => call('githubOpen', 'token')), el('small', { textContent: 'The name and "repo" are filled in for you.' })),
      el('li', { textContent: 'Choose when it runs out. The end of your module is a good choice. After that day you make a new one.' }), el('li', { textContent: 'Press "Generate token", then copy it. GitHub shows it only once.' }), el('li', {}, el('label', {}, 'Paste it here', token))));
    if (who.offer) out.push(el('label', { className: 'gh-check' }, everywhere, 'Use this sign-in for Git in the terminal too'));
    const form = el('form', { onsubmit: async e => {
      e.preventDefault(); const text = token.value; if (!text.trim()) { tell(bad, 'Paste your token first.'); return token.focus(); }
      token.value = '';               // the page doesn't hold on to it
      const s = await working(yes, bad, 'Checking…', () => call('githubToken', text, everywhere.checked)); if (s) signedIn(s); else token.focus();
    } }, ...out, el('p', { className: 'gh-note', textContent: 'It is kept in your Mac’s Keychain, never in your project.' }), bad, el('div', { className: 'row end' }, act('Cancel', sign.close), yes));
    sign.body.replaceChildren(form); (sign.body.querySelector('button')).focus();
  }
  async function byCode(b, bad) {
    const r = await working(b, bad, 'Asking GitHub…', () => call('githubCode')); if (!r) return; const mine = ++turn;
    const wrong = trouble(), copy = act('Copy the code', () => { call('githubCodeCopy'); copy.textContent = 'Copied'; });
    sign.body.replaceChildren(el('p', { textContent: 'Type this code on the page that opens, then choose Authorize:' }), el('output', { className: 'gh-code', textContent: r.code, aria: { label: 'Your code: ' + r.code.split('').join(' ') } }),
      el('div', { className: 'row' }, act('Open GitHub', () => { call('githubCodeCopy'); call('githubOpen', 'device'); }, 'primary'), copy), el('p', { textContent: 'Waiting for you to finish on GitHub…', aria: { role: 'status' } }), wrong, el('div', { className: 'row end' }, act('Cancel', () => { turn++; call('githubCodeStop'); drawAccount(); })));
    sign.body.querySelector('.primary').focus();
    try { const s = await call('githubCodeWait'); if (mine === turn) signedIn(s); } catch (e) { if (mine === turn) { drawAccount(); tell(sign.body.querySelector('[role=alert]'), inWords(e.message)); } }
  }

  /* ---------- copying a project ---------- */
  const copy = box('gh-copy', 'Copy from GitHub'); let list = [], chosen = null, going = false, bar = null;
  copy.d.oncancel = e => { if (going) { e.preventDefault(); call('copyStop'); } };
  ctx.on('copyProgress', n => { if (bar) { bar.value = n; bar.nextSibling.textContent = n + '%'; } });
  async function copyFrom() {
    list = []; chosen = null; going = false;
    const q = el('input', { type: 'text', spellcheck: false, placeholder: 'Search, or paste a link or owner/name', aria: { label: 'Search your projects, or paste a link' } }), rows = el('ul', { className: 'gh-list', aria: { role: 'listbox', label: 'Your projects' } });
    const note = el('p', { className: 'gh-note', aria: { role: 'status' } }), where = el('span'), bad = trouble(), yes = el('button', { className: 'primary', textContent: 'Copy', disabled: true }), no = act('Cancel', () => going ? call('copyStop') : copy.close());
    const change = act('Change…', async () => { where.textContent = await call('copyChoose'); }), foot = el('div', { className: 'gh-where' }, 'Put it in ', where, change);
    let at = 0, seen = [], run = 0;
    const draw = async () => {
      const mine = ++run, text = q.value.trim(), low = text.toLowerCase(); seen = list.filter(r => (r.full + ' ' + (r.about || '')).toLowerCase().includes(low));
      const link = text.includes('/') ? await call('copyLink', text).catch(() => null) : null; if (mine !== run) return;
      if (link && !seen.some(r => r.full.toLowerCase() === link.label.toLowerCase())) seen.unshift({ full: link.label, link: text, about: 'From your link' });
      seen = seen.slice(0, 200); at = Math.min(at, Math.max(0, seen.length - 1)); chosen = seen[at] || null; yes.disabled = !chosen;
      rows.replaceChildren(...seen.map((r, i) => el('li', { id: 'gh-row-' + i, onclick: () => { at = i; mark(); q.focus(); }, ondblclick: () => form.requestSubmit(), aria: { role: 'option', selected: i === at } }, el('b', { textContent: r.full }), ...(r.hidden ? [el('i', { textContent: 'Private' })] : []), ...(r.invite ? [el('i', { textContent: 'Invited' + (r.by ? ' by ' + r.by : '') })] : []), el('span', { textContent: r.at ? 'Changed ' + ago(r.at) : r.about || '' }))));
      rows.hidden = !seen.length; if (list.length) note.textContent = seen.length ? '' : 'Nothing matches. You can paste a link to any public project.'; mark();
    };
    const mark = () => { [...rows.children].forEach((n, i) => n.setAttribute('aria-selected', i === at)); chosen = seen[at] || null; rows.children[at]?.scrollIntoView({ block: 'nearest' }); q.setAttribute('aria-activedescendant', seen.length ? 'gh-row-' + at : ''); };
    q.oninput = () => { at = 0; draw(); }; q.onkeydown = e => { const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (by && seen.length) { e.preventDefault(); at = (at + by + seen.length) % seen.length; mark(); } };
    const lock = on => { going = on; q.disabled = change.disabled = on; rows.inert = on; };
    const form = el('form', { onsubmit: async e => {
      e.preventDefault(); if (!chosen || going) return; const pick = chosen; lock(true); bar = el('progress', { max: 100, value: 0, aria: { label: 'Copying' } }); note.replaceChildren(bar, el('span', { textContent: '0%' }));
      const r = await working(yes, bad, 'Copying…', async () => { if (pick.invite) { await call('githubAccept', pick.invite); pick.invite = 0; } return call('copyStart', pick.link || pick.full); });
      lock(false); bar = null; note.textContent = '';
      if (r?.path) { copy.close(); await ctx.openFolder(r.path); say(`Copied ${pick.full}.`); }
      else if (r?.exists) { tell(bad, `There is already something called ${r.name} in ${r.where}. Open it, or choose another place.`); bad.append(' ', act('Open it', () => { copy.close(); ctx.openFolder(r.exists); })); }
      else { if (bad.hidden) note.textContent = 'Stopped. Nothing was left behind.'; q.focus(); }
    } }, q, note, rows, foot, bad, el('div', { className: 'row end' }, no, yes));
    copy.body.replaceChildren(form); where.textContent = await call('copyPlace'); copy.open(); q.focus();
    async function load() {
      note.textContent = 'Getting your projects…';
      try { const s = await call('githubState', true); if (!s.login || s.expired) throw new Error('SIGN_IN'); list = await call('githubRepos'); if (!list.length) note.textContent = 'You have no projects on GitHub yet. You can still paste a link.'; await draw(); }
      catch (e) { if (/^SIGN_IN/.test(e.message)) note.replaceChildren('Sign in to see your own projects. Public ones can be copied without that. ', act('Sign in…', () => account(load))); else note.textContent = inWords(e.message); draw(); }
    }
    load();
  }

  /* ---------- putting this folder on GitHub ---------- */
  const put = box('gh-put', 'Put on GitHub');
  async function putOn() {
    if (ctx.status?.github) return call('confirm', 'This project is already on GitHub.', ctx.status.github, 'Open on GitHub').then(y => y && view());
    if (!await ctx.saveAll()) return; const s = await call('githubState', true);
    if (!s.login || s.expired) return account(putOn);
    const bad = trouble(); put.body.replaceChildren(el('p', { textContent: 'Looking through this folder…', aria: { role: 'status' } })); put.open();
    let p; try { p = await call('publishPlan'); } catch (e) { put.body.replaceChildren(el('p', { className: 'gh-bad', textContent: inWords(e.message) }), el('div', { className: 'row end' }, act('Close', put.close))); return; }
    const name = el('input', { type: 'text', value: p.name, spellcheck: false }), radio = (value, on) => el('input', { type: 'radio', name: 'gh-seen', value, checked: on }), hidden = radio('private', true), open = radio('public', false);
    const warn = el('p', { className: 'gh-warn', hidden: true, textContent: 'Anyone in the world will be able to read all of it. Check that your module allows this, because sharing coursework publicly can count as cheating.' });
    const yes = el('button', { className: 'primary', textContent: 'Put on GitHub' }); hidden.onchange = open.onchange = () => { warn.hidden = !open.checked; };
    const ticks = p.risks.map(r => { const c = el('input', { type: 'checkbox', checked: true }); c.dataset.path = r.path; return [c, r]; });
    const form = el('form', { onsubmit: async e => {
      e.preventDefault(); const n = name.value.trim(); if (!n) { tell(bad, 'Give it a name first.'); return name.focus(); }
      const secrets = p.first ? ticks.filter(([c]) => !c.checked).length : p.risks.length;
      if ((open.checked || secrets) && !await call('confirm', open.checked ? `Let anyone in the world read ${n}?` : `Send ${secrets === 1 ? 'a file' : secrets + ' files'} that may hold a password or key?`, open.checked ? (secrets ? 'It includes files that may hold a password or key. ' : '') + 'Even if you hide it later, someone may already have a copy.' : 'Everyone you invite will be able to read it, now and in the project’s history.', open.checked ? 'Make it public' : 'Send anyway', true)) return;
      const r = await working(yes, bad, 'Sending…', () => ctx.named(() => call('publish', { name: n, open: open.checked, leave: ticks.filter(([c]) => c.checked).map(([c]) => c.dataset.path) })));
      ctx.refreshGit(); if (!r) { if (await call('gitExtra').then(x => x.github, () => '')) bad.append(' It was made on GitHub, but your files aren’t there yet. Close this and press Push.'); return; }
      put.body.replaceChildren(el('p', {}, 'Your project is at ', el('b', { textContent: 'github.com/' + r.full }), '.', r.waiting ? ` ${r.waiting === 1 ? '1 change isn’t' : r.waiting + ' changes aren’t'} committed yet, so commit and push to send ${r.waiting === 1 ? 'it' : 'them'} too.` : ''), el('div', { className: 'row end' }, act('Open on GitHub', view), act('Invite a teammate…', () => { put.close(); invite(); }), act('Done', put.close, 'primary')));
      put.body.querySelector('.primary').focus();
    } }, el('label', {}, 'Name', name),
      el('fieldset', {}, el('legend', { textContent: 'Who can see it?' }), el('label', {}, hidden, el('span', {}, el('b', { textContent: 'Private' }), ' Only you and people you invite')), el('label', {}, open, el('span', {}, el('b', { textContent: 'Public' }), ' Anyone'))), warn,
      ...(p.risks.length ? [el('fieldset', { className: 'gh-risks' }, el('legend', { textContent: p.first ? 'Leave these out' : 'Check these first' }), ...(p.first ? ticks.map(([c, r]) => el('label', {}, c, el('span', {}, el('b', { textContent: r.path }), ' ' + r.why))) : [el('p', { textContent: 'They are in your earlier commits, so they go to GitHub too:' }), ...p.risks.map(r => el('p', {}, el('b', { textContent: r.path }), ' ' + r.why))]))] : []),
      el('p', { className: 'gh-note', textContent: p.first ? `Tinker makes the first commit for you.${p.ignoring ? '' : ' It also adds a .gitignore, which leaves out .env files and files that programs make for themselves.'}` : p.waiting ? `${p.waiting === 1 ? '1 change isn’t' : p.waiting + ' changes aren’t'} committed, so ${p.waiting === 1 ? 'it stays' : 'they stay'} on this Mac for now.` : 'All your commits go too.' }),
      bad, el('div', { className: 'row end' }, act('Cancel', put.close), yes));
    put.body.replaceChildren(form); name.focus(); name.select();
  }
  const invite = ctx.attempt(async () => {
    if (!ctx.status?.github) return say('Put this project on GitHub first.', true);
    const r = await ctx.ask({ title: 'Invite a teammate', text: `They will be able to read and change ${ctx.status.github}.`, fields: [{ label: 'Their GitHub username' }], yes: 'Invite' }); if (!r) return;
    try { say(await call('githubInvite', r[0])); } catch (e) { say(inWords(e.message), true); if (/^SIGN_IN/.test(e.message)) account(invite); }
  });
  const view = async () => { try { await call('githubView'); } catch (e) { say(e.message, true); } };

  /* ---------- pulling and pushing ---------- */
  let notice = null;           // a problem in the Git view with a button that puts it right
  const files = n => n === 1 ? '1 file' : n + ' files', commits = n => n === 1 ? '1 commit' : n + ' commits';
  function stuck(e, again) {
    const m = e.message;
    if (m === 'NO_REMOTE') return putOn();
    notice = /^SIGN_IN|sign in|sign-in/i.test(gitSays(m)) ? { text: gitSays(m), button: 'Sign in…', run: () => account(again) } : /pushed first/.test(gitSays(m)) ? { text: gitSays(m), button: 'Pull, then push', run: () => pull(true) } : null;
    if (notice) ctx.go('git'); throw e;
  }
  async function pull(thenPush) {
    if (!await ctx.saveAll()) return; let done = null;
    await ctx.doGit('Pull', async () => {
      notice = null; let asked = false;
      try {
        for (;;) {
          done = await ctx.named(() => call('gitPull')); if (!done.uncommitted) break;
          if (asked) throw new Error('There are changes that aren’t committed outside this folder. Open the whole project, commit them, then pull.'); asked = true;
          const r = await ctx.ask({ title: 'Commit your work first?', text: `You have changes in ${files(done.uncommitted)} that aren’t committed. Committing them keeps them safe while your teammate’s work is added.`, fields: [{ label: 'What did you change?' }], yes: 'Commit and pull' });
          if (!r) { done = null; return { say: 'Nothing was pulled. Your changes are as they were.' }; }
          const s = await call('gitStatus'), all = [...new Set([...s.changed, ...s.staged].map(c => c.path))];
          if (all.length) { if (s.changed.length) await call('gitStage', s.changed.map(c => c.path)); await ctx.named(() => call('gitCommit', r[0])); }
        }
      } catch (e) { done = null; return stuck(e, () => pull(thenPush)); }
      return { say: !done.got ? 'You already have everything from GitHub.' : done.clashes ? `You and your teammate changed the same thing in ${files(done.clashes)}. Choose what to keep.` : `Pulled ${commits(done.got)}${done.joined ? ' and joined them with yours' : ''}.` };
    });
    if (done?.clashes) ctx.go('git'); else if (done && thenPush) push();
  }
  const push = async () => { let sent = 0; await ctx.doGit('Push', async () => { notice = null; sent = ctx.status?.ahead; try { await call('gitPush'); } catch (e) { return stuck(e, push); } return { say: sent ? `Pushed ${commits(sent)}.` : 'Pushed. GitHub has everything.' }; }); };

  /* ---------- in the Git view ---------- */
  let head = null, log = null, count = 20, open = '', details = null, asking = 0;
  const history = el('section', { className: 'gh-log', aria: { label: 'Recent commits' } });
  async function loadLog(status) {
    const mine = ++asking, key = [ctx.folder, status.head, status.ahead, count].join(); if (key === head) return; head = key;
    const l = status.head ? await call('gitLog', count).catch(() => null) : null; if (mine === asking) { log = l; drawLog(); }
  }
  const showFile = ctx.attempt(async (c, f) => { const { before, after } = await call('gitCommitFile', c.id, f.path); ctx.showDiff(`commit:${c.id.slice(0, 9)}:${f.path}`, f.path, before, after, `${base(f.path)} (${c.id.slice(0, 7)})`); });
  const toggle = ctx.attempt(async c => { if (open === c.id) { open = ''; return drawLog(); } open = c.id; details = null; drawLog(); const d = await call('gitCommitFiles', c.id); if (open === c.id) { details = d; drawLog(); if (d.length === 1) showFile(c, d[0]); } });
  function drawLog() {
    const at = history.contains(document.activeElement) && document.activeElement.dataset.id;
    history.replaceChildren(...(log?.list.length ? [el('h3', { textContent: 'Recent commits' }), el('ul', {}, ...log.list.map(c => {
      const b = el('button', { className: 'gh-commit', title: `${c.text}\n${c.who}, ${new Date(c.at).toLocaleString('en-GB')}`, onclick: () => toggle(c), aria: { expanded: open === c.id } }, el('b', { textContent: c.joins && /^Merge (remote-tracking )?branch/.test(c.text) ? 'Joined with a teammate’s work' : c.text || '(no message)' }), el('span', { textContent: `${c.who}, ${ago(c.at)}${c.here ? ' · not pushed yet' : ''}` })); b.dataset.id = c.id;
      return el('li', {}, b, ...(open !== c.id ? [] : [details ? el('ul', { className: 'gh-files' }, ...(details.length ? details.map(f => { const x = el('button', { title: f.path, onclick: () => showFile(c, f) }, base(f.path), el('span', { textContent: f.kind })); x.dataset.id = c.id + f.path; return el('li', {}, x); }) : [el('li', { textContent: 'No files changed.' })])) : el('p', { textContent: 'Loading…' })]));
    })), ...(log.more && count < 500 ? [act('Show more', () => { count = Math.min(500, count + 50); loadLog(ctx.status); })] : [])] : []));
    if (at) [...history.querySelectorAll('button')].find(b => b.dataset.id === at)?.focus();
  }
  function drawGit(g, status) {
    if (notice) { const n = notice, x = el('div', { className: 'gh-notice', aria: { role: 'alert' } }, el('p', { textContent: n.text }), el('div', { className: 'row' }, act(n.button, () => { notice = null; ctx.refreshGit(); n.run(); }, 'primary'), act('Dismiss', () => { notice = null; ctx.refreshGit(); }))); const row = g.querySelector('.row'); row ? row.after(x) : g.append(x); }
    if (!status) return; if (!status.repo) { if (!status.missing) g.append(act('Put on GitHub…', putOn)); return; }
    if (status.merge === undefined) return;
    const foot = status.github ? [el('p', { className: 'gh-link', title: status.github }, 'On GitHub: ', el('b', { textContent: status.github })), el('div', { className: 'row' }, act('Open', view), act('Invite…', invite), Object.assign(act(status.you || 'Sign in…', () => account()), { title: 'GitHub account' }))] : status.remote ? [] : [act('Put on GitHub…', putOn)];
    if (!status.merge) g.append(...foot); g.append(history); loadLog(status);
  }
  const start = act('Copy from GitHub', copyFrom, ''); $('w-new').after(start); start.id = 'w-github';
  ctx.on('gitFetched', () => ctx.refreshGit());
  return {
    commands: { github: () => account(), copyFromGithub: copyFrom, putOnGithub: ctx.attempt(putOn), openOnGithub: view, inviteTeammate: invite, pull: () => pull(), push },
    names: [['Pull', 'pull'], ['Push', 'push'], ['Copy from GitHub', 'copyFromGithub'], ['Put on GitHub', 'putOnGithub'], ['Open on GitHub', 'openOnGithub'], ['Invite a Teammate', 'inviteTeammate'], ['GitHub Account', 'github']],
    needsFolder: ['putOnGithub', 'openOnGithub', 'inviteTeammate', 'pull', 'push'], gitSays,
    on: { git: drawGit, folder() { notice = null; head = log = null; open = ''; count = 20; history.replaceChildren(); } },
  };
};
