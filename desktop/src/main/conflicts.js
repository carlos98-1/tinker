// When both sides changed the same thing: what is left to choose, each side's version, and finishing or cancelling. Part of ./github.js.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { clashes, stray } from '../clash.js';

const literal = p => ':(literal)' + p, PICTURE = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp' };
export default (m, git, { known, branchNow, remoteOf, upstream }) => {
  const sorts = new Map();         // two blob ids -> whether both can be shown as text
  const blob = async id => id ? git(['cat-file', 'blob', id], { buffer: true }) : Buffer.alloc(0);
  const isText = b => { if (b.length > 5e6 || b.includes(0)) return false; try { new TextDecoder('utf-8', { fatal: true }).decode(b); return true; } catch { return false; } };
  // "mode id stage\tpath" lines, gathered by file. Paths are from the top of the project.
  const gather = text => { const by = new Map(); for (const l of text.split('\0')) { const x = l.match(/^(\d+) ([0-9a-f]+) ([123])\t(.+)$/s); if (x) { const f = by.get(x[4]) || {}; f[x[3]] = { mode: x[1], id: x[2] }; by.set(x[4], f); } } return by; };
  async function under() {
    const dir = await git.ask(['rev-parse', '--absolute-git-dir']); if (!dir) return null;
    const has = f => fs.existsSync(path.join(dir, f));
    return { dir, kind: has('MERGE_HEAD') ? 'merge' : has('rebase-merge') || has('rebase-apply') ? 'rebase' : has('CHERRY_PICK_HEAD') ? 'pick' : has('REVERT_HEAD') ? 'pick' : '' };
  }
  async function sort(file, s) {
    if (Object.values(s).some(x => x.mode === '160000')) return 'other';
    if (!s[2] && !s[3]) return 'gone';
    if (!s[2] || !s[3]) return s[1] ? (s[2] ? 'theyDeleted' : 'youDeleted') : (s[2] ? 'onlyYours' : 'onlyTheirs');
    if (s[2].mode === '120000' || s[3].mode === '120000') return 'whole';
    const key = `${s[2].id} ${s[3].id} ${file}`;
    if (!sorts.has(key)) sorts.set(key, isText(await blob(s[2].id)) && isText(await blob(s[3].id)) && !/: merge: unset$/.test(await git.ask(['check-attr', 'merge', '--', file], { cwd: await top() })) ? 'text' : 'whole');
    return sorts.get(key);
  }
  const top = () => git.ask(['rev-parse', '--show-toplevel']);
  const swapSort = k => ({ theyDeleted: 'youDeleted', youDeleted: 'theyDeleted', onlyYours: 'onlyTheirs', onlyTheirs: 'onlyYours' }[k] || k);

  // null when nothing is under way. In a rebase Git calls the other side "ours", so the two are swapped back for the person.
  async function state() {
    const u = await under(); if (!u) return null;
    const open = gather(await git(['ls-files', '-u', '-z', '--full-name', '--', ':/']).catch(() => '')); if (!u.kind && !open.size) return null;
    const pre = await git.ask(['rev-parse', '--show-prefix']), root = await top(), files = [], swap = u.kind === 'rebase';
    const add = async (full, s, chosen) => {
      const rel = full.startsWith(pre) ? full.slice(pre.length) : null, k = await sort(full, s); let left = chosen ? 0 : 1;
      if (!chosen && k === 'text') { const t = await fsp.readFile(path.join(root, full), 'utf8').catch(() => ''); left = clashes(t).length + (stray(t) ? 1 : 0); }
      files.push({ path: rel, full, kind: swap ? swapSort(k) : k, left, chosen });
    };
    for (const [f, s] of open) await add(f, s, false);
    const settled = u.kind ? gather(await git(['ls-files', '--resolve-undo', '-z', '--full-name', '--', ':/']).catch(() => '')) : new Map();
    for (const [f, s] of settled) if (!open.has(f)) await add(f, s, true);
    files.sort((a, b) => a.full < b.full ? -1 : 1);
    let pull = false, others = 0;
    if (u.kind === 'merge') {
      const b = await branchNow(), r = b && await remoteOf(b), up = r && await upstream(b, r.name);
      pull = !!up && await git.is(['merge-base', '--is-ancestor', 'MERGE_HEAD', up]);
      others = Math.max(0, (await git.ask(['diff', '--cached', '--name-only', '--diff-filter=ACMRD', '-z', 'HEAD'])).split('\0').filter(f => f && !settled.has(f) && !open.has(f)).length);
    }
    return { kind: u.kind, pull, others, files };
  }
  // The stages of one file, from the folder that is open. Everything the page names goes through here.
  async function stages(rel) {
    m.inside(rel); const full = await git.ask(['rev-parse', '--show-prefix']) + rel;
    const at = async how => gather(await git(['ls-files', how, '-z', '--full-name', '--', literal(rel)]).catch(() => '')).get(full);
    const open = await at('-u'), s = open || await at('--resolve-undo'); if (!s) throw new Error('This file has nothing left to choose.');
    const u = await under(); return { s, open: !!open, full, u, swap: u?.kind === 'rebase' };
  }
  const other = u => ({ merge: 'MERGE_HEAD', rebase: 'REBASE_HEAD', pick: 'CHERRY_PICK_HEAD' }[u?.kind]);
  async function whoWhen(side, against, full) {
    const base = await git.ask(['merge-base', side, against]), t = await git.ask(['log', '-1', '--format=%an%x1f%aI', ...(base ? [`${base}..${side}`] : [side]), '--', ':(top,literal)' + full]);
    const [who, at] = t.split('\x1f'); return who ? { who, at } : null;
  }
  const api = {
    async mergeFile(rel) {
      const { s, open, full, u, swap } = await stages(rel), k = await sort(full, s), head = other(u), whos = head ? await Promise.all([whoWhen('HEAD', head, full), whoWhen(head, 'HEAD', full)]) : [];
      const side = async n => {
        if (!s[n]) return { none: true, by: whos[n - 2] || null };
        if (s[n].mode === '160000') return { by: null, size: 0 };
        const b = await blob(s[n].id), type = PICTURE[path.extname(rel).slice(1).toLowerCase()], text = isText(b) ? b.toString().replace(/^\ufeff/, '') : null;
        return { by: whos[n - 2] || null, size: b.length, text, crlf: !!text?.includes('\r\n'), end: !b.length || b.at(-1) === 10, picture: type && text === null && b.length < 5e6 ? `data:image/${type};base64,${b.toString('base64')}` : '' };
      };
      return { path: rel, kind: swap ? swapSort(k) : k, chosen: !open, swap, ours: await side(2), theirs: await side(3) };
    },
    // For files that are kept or dropped as a whole. `what`: mine, theirs or delete.
    async mergeKeep(rel, what) {
      const { s, open, swap } = await stages(rel), p = m.inside(rel); if (!open) throw new Error('You already chose for this file. Use "Choose again" first.');
      const n = (what === 'mine') !== swap ? 2 : 3;
      if (what !== 'delete' && !s[n]) throw new Error('That version was deleted.');
      // With only one version, the file as it is now is that version, with anything typed into it since.
      if (what !== 'delete' && !(s[2] && s[3]) && await fsp.lstat(p).then(st => st.isFile(), () => false)) return void await git(['add', '-f', '--', literal(rel)]);
      // Something typed into the file since the pull goes to the Bin, not away.
      const now = await fsp.lstat(p).then(async st => st.isFile() ? (await git(['hash-object', '--', p])).trim() : 'x', () => '');
      if (now && now !== 'x' && !Object.values(s).some(x => x.id === now) && !clashes(await fsp.readFile(p, 'utf8')).length) { await m.shell.trashItem(p); }
      if (what === 'delete') await git(['rm', '-q', '-f', '--ignore-unmatch', '--', literal(rel)]);
      else { await git(['checkout', n === 2 ? '--ours' : '--theirs', '--', literal(rel)]); await git(['add', '-f', '--', literal(rel)]); }
    },
    // Brings the question back as Git first asked it.
    async mergeAgain(rel) {
      const { s, open } = await stages(rel); if (!open) await git(['update-index', '--unresolve', '--', rel]);
      if (s[2] && s[3]) await git(['checkout', '-m', '--', literal(rel)]).catch(e => { if (!/binary/i.test(e.message)) throw e; });
      else if (s[2] || s[3]) await git(['checkout', s[2] ? '--ours' : '--theirs', '--', literal(rel)]);
    },
    async mergeFinish(anyway) {
      const st = await state(); if (!st) throw new Error('There is no pull to finish.');
      if (st.files.some(f => f.path === null && !f.chosen)) throw new Error('Some files that need a choice are outside this folder. Open the whole project to finish.');
      const root = m.root, waiting = st.files.filter(f => !f.chosen);
      for (const f of waiting) {
        if (f.kind !== 'text') throw new Error(`Choose what to do with ${path.basename(f.path)} first.`);
        const t = await fsp.readFile(path.join(root, f.path), 'utf8').catch(() => ''), n = clashes(t).length; if (n) throw new Error(`${path.basename(f.path)} still has ${n === 1 ? 'a clash' : n + ' clashes'} to choose.`);
        const line = stray(t); if (line && anyway !== true) return { line, path: f.path };
      }
      if (st.kind === 'merge') await known();
      if (waiting.length) await git(['add', '-A', '-f', '--', ...waiting.map(f => literal(f.path))]);
      if (st.kind === 'merge') await git(['commit', '-q', '--no-edit', '--cleanup=strip']);
      return { kind: st.kind };
    },
    async mergeCancel() { if ((await under())?.kind !== 'merge') throw new Error('There is no pull to cancel.'); await git(['merge', '--abort']); },
  };
  return { api, state };
};
