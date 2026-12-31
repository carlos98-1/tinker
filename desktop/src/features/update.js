// The "Update" button in the status bar, and the little window it opens.
const COMMAND = 'curl -fsSL https://carlos98-1.github.io/tinker/desktop/install.sh | bash';
export default ctx => {
  const { $, el, call, send, say } = ctx;
  const b = el('button', { id: 'update', hidden: true, onclick: () => show() }); $('lang').after(b);
  const list = el('ul'), title = el('h2'), text = el('p', { role: 'status' }), yes = el('button', { id: 'up-yes', className: 'primary' }), no = el('button', { className: 'small', textContent: 'Not now' }), code = el('code', { textContent: COMMAND, hidden: true });
  const d = el('dialog', { id: 'up', aria: { label: 'Update Tinker' } }, title, list, text, code, el('div', { className: 'row end' }, no, yes)); document.body.append(d);
  no.onclick = () => d.close();
  let found = null, stage = 'found';
  function draw(problem = '') {
    b.hidden = !found?.latest; b.textContent = { found: 'Update', busy: 'Updating…', ready: 'Restart to update' }[stage];
    title.textContent = `Tinker ${found.latest} is ready`; list.replaceChildren(...found.news.map(t => el('li', { textContent: t })));
    text.textContent = problem || { found: 'You can keep working while it downloads.', busy: 'Downloading. You can close this and keep working.', ready: 'Tinker will close for a few seconds, then open again. Anything running in its terminal will stop.' }[stage];
    text.className = problem ? 'bad' : ''; code.hidden = !problem && found.can; yes.hidden = !found.can; yes.disabled = stage === 'busy';
    if (!found.can) text.textContent = 'To install it, quit Tinker and paste this into Terminal:';
    yes.textContent = { found: problem ? 'Try again' : 'Update', busy: 'Downloading…', ready: 'Restart Tinker' }[stage];
  }
  const show = () => { draw(); if (!d.open) d.showModal(); };
  yes.onclick = async () => {
    if (stage === 'ready') { d.close(); if (await ctx.closeAllKeeping()) send('updateRestart'); return; }
    stage = 'busy'; draw();
    try { await call('updatePrepare'); stage = 'ready'; draw(); if (!d.open) say('The update is ready. Restart Tinker when it suits you.'); }
    catch (e) { stage = 'found'; draw(e.message + ' You can also quit Tinker and paste this into Terminal:'); if (!d.open) say(e.message, true); }
  };
  async function check(asked) {
    if (stage !== 'found') return asked && show();
    try { const r = await call('updateCheck'); found = r; b.hidden = !r.latest; if (r.latest) { draw(); if (asked) show(); } else if (asked) say(`Tinker ${r.now} is the newest version.`); }
    catch (e) { if (asked) say(e.message, true); }
  }
  setTimeout(async () => {
    const r = await call('updateResult').catch(() => null);
    if (r) r.ok ? say(`Updated to Tinker ${r.version}.`) : say(`The update didn’t go in${r.why ? ': ' + r.why : '.'} You still have the old version.`, true);
    check();
  }, 3000);
  setInterval(check, 6 * 3600e3);
  return { commands: { update: () => check(true) }, names: [['Check for Updates', 'update']] };
};
