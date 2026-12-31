// The variables panel for Python. The debugger itself is Python's own and runs in the terminal; see debug() in renderer.js.
import { sharedPanel } from './varpanel.js';

export default ctx => {
  const { call, say } = ctx, { panel, toggle } = sharedPanel(ctx);
  let s = null, state = null, timer = 0;
  const things = new Map();
  // Every open thing in a row gets a number, which the panel uses to ask for what is inside it.
  const plain = rows => rows.map(r => { const o = { name: r.name, type: r.type, value: r.value }; if (r.kids) { o.id = things.size; things.set(o.id, r); } return o; });
  const source = {
    kids: async (id, limit) => { const r = things.get(id); return r ? { rows: plain(r.kids.slice(0, limit)), more: r.more ? 0 : Math.max(0, r.kids.length - limit), note: r.more } : { rows: [], more: 0 }; },
    frame: async i => { const f = state?.frames.find(f => f.i === i); if (!f || !s) return null; await ctx.stopAt(s, f.file, f.line); return plain(f.rows); },
  };
  const base = p => p.split('/').pop();
  return {
    on: {
      debugStart: mine => {
        s = mine; state = null; panel.use(source); panel.clear();
        mine.vars = toggle;
        mine.end = () => { if (s !== mine) return; s = state = null; clearTimeout(timer); things.clear(); panel.clear(); panel.node.hidden = true; };
        call('pyVars').catch(() => {});          // forget anything left from before
      },
      debugStop: async mine => {
        clearTimeout(timer); const got = await call('pyVars').catch(() => null); if (s !== mine || !got?.frames?.length) return;
        state = got; things.clear(); panel.node.hidden = ctx.pref('vars') === false;
        await panel.show({ depth: got.depth, rows: plain(got.frames[0].rows), frames: got.frames.map(f => ({ i: f.i, name: f.name, note: `${base(f.file)}, line ${f.line}` })), error: got.error && `${got.over ? 'The program stopped with an error here. ' : 'An error happened here. '}${got.error}` });
        if (got.over) { const f = got.frames[0], m = got.error.match(/^(\w+)(?:: ([\s\S]*))?$/) || [, 'Error', got.error]; ctx.emit('crash', { name: m[1], message: m[2] || '', lang: 'py', where: { path: f.file.startsWith(ctx.folder + '/') ? f.file.slice(ctx.folder.length + 1) : f.file, line: f.line } }); }
        if (got.over) say(`Stopped by an error: ${got.error}`, true);
      },
      debugGo: mine => { clearTimeout(timer); timer = setTimeout(() => { if (s === mine) { panel.running('Running. If it asks for something, type in the terminal.'); mine.t.x.focus(); } }, 250); },
    },
  };
};
