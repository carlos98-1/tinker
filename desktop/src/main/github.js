// Signing in to GitHub, copying projects from it, putting them on it, and pulling and pushing.
// The sign-in is kept only by Git's own credential helper (the Keychain on a Mac). It is never written down here or sent to the page.
import { clipboard } from 'electron';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runner } from './gitrun.js';
import conflicts from './conflicts.js';

// From github.com/settings/applications/new, with "Enable Device Flow" ticked. While this is empty, only the token way is offered.
const GITHUB_CLIENT_ID = '';

// The tests use a stand-in for GitHub on this computer. Installed copies never do.
const pretend = (name, re) => process.env.TINKER_DATA && re.test(process.env[name] || '') ? process.env[name] : '';
const LOCAL = /^http:\/\/127\.0\.0\.1:\d+$/;
const API = pretend('TINKER_GITHUB_API', LOCAL) || 'https://api.github.com', WEB = pretend('TINKER_GITHUB_API', LOCAL) || 'https://github.com', CLIENT = pretend('TINKER_GITHUB_CLIENT', /^\w+$/) || GITHUB_CLIENT_ID;
const EVERY = +pretend('TINKER_FETCH_MS', /^\d+$/) || 180000;

const PAGES = { token: 'https://github.com/settings/tokens/new?description=Tinker&scopes=repo', device: 'https://github.com/login/device', tokens: 'https://github.com/settings/tokens' };
const OWNER = /^[A-Za-z0-9][\w-]{0,99}$/, NAME = /^(?!\.{1,2}$)[\w.][\w.-]{0,99}$/, GITHUB = 'https://github.com/';
const wait = ms => new Promise(r => setTimeout(r, ms));

// What someone may paste: owner/name, a link to any page of a project, or another site's https address.
export function readLink(text) {
  const t = String(text).trim();
  if (!t || t.length > 500 || /[\s\0-\x1f\x7f\\]/.test(t) || t.startsWith('-')) return null;
  const m = t.match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|(git@github\.com:|ssh:\/\/git@github\.com\/))?([^/:@?#]+)\/([^/:@?#]+)(?:[/?#].*)?$/i);
  if (m) {
    const name = m[3].replace(/\.git$/i, ''); if (!OWNER.test(m[2]) || !NAME.test(name)) return null;
    return { owner: m[2], name, ssh: !!m[1], url: m[1] ? `git@github.com:${m[2]}/${name}.git` : `${GITHUB}${m[2]}/${name}.git` };
  }
  let u; try { u = new URL(t); } catch { return null; }
  const name = decodeURIComponent(u.pathname.replace(/\/+$/, '').split('/').pop().replace(/\.git$/i, '').replace(/%(?![0-9a-f]{2})/gi, ''));
  if (u.protocol !== 'https:' || u.username || u.password || /^(www\.)?github\.com$/i.test(u.hostname) || !NAME.test(name)) return null;
  return { name, url: u.href };
}

const RISKY = /(^|\/)(\.env(\.(?!example|sample|template)[\w-]+)*|\.netrc|\.pgpass|id_(rsa|dsa|ecdsa|ed25519)|[^/]*\.(pem|key|p12|pfx|jks|keystore)|(client_secret|service[-_]?account|credentials|secrets?)[^/]*\.(json|ya?ml|toml|ini|txt))$/i;
const SECRET = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{36,}|\bgithub_pat_\w{40,}|\bsk-[\w-]{24,}|\bAIza[\w-]{35}\b|\bxox[abpr]-[\w-]{20,}/;
const MB = 1048576, IGNORE = '# Files Git should leave out\n.DS_Store\n.env\n.idea/\n\n# Python\n__pycache__/\n*.pyc\n.venv/\nvenv/\n\n# Java\n*.class\n\n# JavaScript\nnode_modules/\n';
const literal = p => ':(literal)' + p, ignoreLine = p => '/' + p.replace(/[\\*?[\]]/g, '\\$&').replace(/ $/, '\\ ');

export default m => {
  const git = runner(m), mac = process.platform === 'darwin';
  const me = () => m.state.github || null, keep = who => { m.state.github = who; m.saveState(); };

  /* ---------- the sign-in ---------- */
  // Which helper keeps it: the one the person's Git already uses, or the Mac's Keychain for our own calls only.
  async function helper() {
    if (me()?.own) return ['-c', 'credential.https://github.com.helper=', '-c', 'credential.https://github.com.helper=osxkeychain'];
    const has = (await git.ask(['config', '--get-urlmatch', 'credential.helper', GITHUB], { cwd: os.homedir() }));
    return has ? [] : mac ? ['-c', 'credential.helper=osxkeychain'] : null;
  }
  const creds = async () => [...await helper() || [], ...(me()?.stored ? ['-c', `credential.https://github.com.username=${me().login}`] : [])];
  const lines = o => 'protocol=https\nhost=github.com\n' + Object.entries(o).map(([k, v]) => `${k}=${v}\n`).join('') + '\n';
  async function saved(args, username) {
    const t = await git(['-c', 'credential.interactive=never', ...args, 'credential', 'fill'], { cwd: os.homedir(), input: lines(username ? { username } : {}), limit: 60000 }).catch(() => '');
    const get = k => t.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1] || ''; return get('password') ? { user: get('username'), token: get('password') } : null;
  }
  async function token() { const h = await helper(); return h && (await saved(h, me()?.stored ? me().login : ''))?.token || ''; }

  async function api(method, where, body, key) {
    key ??= await token(); if (!key) throw new Error('SIGN_IN');
    let r;
    try {
      r = await fetch(API + where, { method, signal: AbortSignal.timeout(20000), headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Tinker', Authorization: 'Bearer ' + key, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    } catch { throw new Error('Couldn’t reach GitHub. Check your internet connection, then try again.'); }
    const data = await r.json().catch(() => null); if (r.ok) return { data, status: r.status, headers: r.headers };
    const e = why => Object.assign(new Error(why), { status: r.status, said: JSON.stringify(data?.errors || '') + (data?.message || '') });
    if (r.status === 401) throw e('SIGN_IN_AGAIN');
    if (r.headers.get('x-github-sso')) throw e('This organisation wants you to approve your token first. On GitHub’s tokens page, choose "Configure SSO" beside it.');
    if (r.status === 429 || r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0') throw e('GitHub has had too many requests from this account. Wait a few minutes, then try again.');
    if (r.status >= 500) throw e('GitHub is having trouble right now. Try again in a few minutes.');
    throw e({ 403: 'GitHub says this account isn’t allowed to do that.', 404: 'GitHub couldn’t find that, or this account can’t see it.' }[r.status] || 'GitHub said no: ' + String(data?.message || r.status).slice(0, 200));
  }
  async function person(key) {
    const { data, headers } = await api('GET', '/user', null, key);
    if (!OWNER.test(data?.login || '')) throw new Error('GitHub’s answer made no sense. Try again later.');
    const scopes = headers.get('x-oauth-scopes'), until = Date.parse((headers.get('github-authentication-token-expiration') || '').replace(' UTC', 'Z').replace(' ', 'T'));
    return { login: data.login, name: String(data.name || '').slice(0, 100), id: +data.id || 0, until: until || 0, ...(scopes !== null && !/\brepo\b/.test(scopes) ? { narrow: true } : {}) };
  }
  // Checks a new token, has Git's helper keep it, and makes sure it really did.
  async function signIn(key) {
    let who; try { who = await person(key); } catch (e) { throw e.status === 401 ? new Error('GitHub didn’t accept that token. Copy it again, or make a new one.') : e; }
    if (who.narrow) throw new Error('That token can’t open private projects. Make a new one with "repo" ticked.');
    let own = false, h = await helper(); if (!h) throw new Error('Git on this computer has nowhere safe to keep your sign-in, so it wasn’t saved.');
    const store = async () => { await git([...h, 'credential', 'approve'], { cwd: os.homedir(), input: lines({ username: who.login, password: key }), limit: 60000 }).catch(() => {}); return (await saved(h, who.login))?.token === key; };
    if (!await store()) { own = mac; if (own) h = ['-c', 'credential.https://github.com.helper=', '-c', 'credential.https://github.com.helper=osxkeychain']; if (!own || !await store()) throw new Error('Your sign-in was right, but it couldn’t be saved in the Keychain. Unlock your Keychain, then try again.'); }
    keep({ ...who, stored: true, own }); wake(); return state();
  }
  const state = async () => { const w = me(), h = await helper(); return { login: w?.login || '', name: w?.name || '', stored: !!w?.stored, until: w?.until || 0, expired: !!w?.expired, device: !!CLIENT, offer: mac && (!!h?.length) }; };
  const refused = e => { if (/^SIGN_IN/.test(e.message)) { if (me()) keep({ ...me(), expired: true }); } throw e; };

  let asking = null;           // a sign-in with a code that is under way
  async function form(where, fields) {
    const r = await fetch(WEB + where, { method: 'POST', signal: AbortSignal.timeout(20000), headers: { Accept: 'application/json', 'User-Agent': 'Tinker' }, body: new URLSearchParams(fields) });
    const d = await r.json().catch(() => null); if (!d) throw new Error('Couldn’t start signing in. Try again in a few minutes.'); return d;
  }

  /* ---------- this folder's project ---------- */
  async function remoteOf(branch) {
    const names = (await git.ask(['remote'])).split('\n').filter(Boolean), mine = branch && await git.ask(['config', `branch.${branch}.remote`]);
    const name = names.includes(mine) ? mine : names.includes('origin') ? 'origin' : names[0]; if (!name || name.startsWith('-')) return null;
    const link = readLink(await git.ask(['config', '--get', `remote.${name}.url`]));
    return { name, owner: link?.owner, repo: link?.owner && link.name, ssh: !!link?.ssh };
  }
  const branchNow = () => git.ask(['symbolic-ref', '--short', '-q', 'HEAD']);
  const upstream = async (b, remote) => await git.ask(['rev-parse', '--verify', '-q', '--symbolic-full-name', '@{upstream}']) || (await git.is(['rev-parse', '--verify', '-q', `refs/remotes/${remote}/${b}`]) ? `refs/remotes/${remote}/${b}` : '');
  const known = async () => { if (!await git.ask(['config', 'user.email']) || !await git.ask(['config', 'user.name'])) throw new Error('NEEDS_NAME'); };
  const born = () => git.is(['rev-parse', '--verify', '-q', 'HEAD']);

  /* ---------- quiet fetching ---------- */
  // Never brings up a password question: without a sign-in it only tries what is open to everyone.
  let timer = 0, last = 0, may = false, dead = false;
  async function look() {
    if (!m.root || !m.win?.isFocused() || dead || Date.now() - last < EVERY * .9) return;
    const root = m.root; last = Date.now();
    try {
      if (!await git.is(['rev-parse', '--git-dir'], { quiet: true })) return;
      const r = await remoteOf(await branchNow()); if (!r || m.root !== root) return;
      const url = await git.ask(['config', '--get', `remote.${r.name}.url`]), viaSsh = /^ssh:|^[^/]+@[^/]+:/.test(url); if (viaSsh && !may) return;
      const signed = may || me() && !me().expired && r.owner;
      await git([...(signed ? await creds() : ['-c', 'credential.helper=']), 'fetch', '-q', '--no-recurse-submodules', '--no-auto-maintenance', '--', r.name], { net: true, quiet: true, limit: 60000 });
      if (m.root === root) m.send('gitFetched');
    } catch (e) { if (m.root === root && !/STOPPED|timed out|resolve|connect/i.test(e.message)) dead = true; }      // not without asking, so leave it until the person pulls or pushes
  }
  const wake = () => { dead = false; last = 0; if (m.root) setTimeout(look, 1500); };
  m.app.on('browser-window-focus', () => setTimeout(look, 500));

  /* ---------- copying ---------- */
  let into = null, copying = null;
  const place = () => into ??= [m.state.copyInto, m.app.getPath('documents'), os.homedir()].find(d => { try { return d && fs.statSync(d).isDirectory(); } catch { return false; } });
  const short = p => p.startsWith(os.homedir() + path.sep) ? '~' + p.slice(os.homedir().length) : p;

  /* ---------- what would go on GitHub ---------- */
  // Lists what Git would take from a folder it doesn't look after yet, using a throwaway repository elsewhere.
  async function plan() {
    if (!m.root) throw new Error('Open a folder first.');
    const repo = await git.is(['rev-parse', '--git-dir']), first = !repo || !await born(), risks = [];
    if (repo) {
      if (await git.ask(['rev-parse', '--show-prefix'])) throw new Error('This folder is part of a bigger project: ' + short(await git.ask(['rev-parse', '--show-toplevel'])) + '. Open that folder to put it on GitHub.');
      if (await git.ask(['remote'])) throw new Error('This project is already linked to a server.');
      if (!first && !await branchNow()) throw new Error('Switch to a branch first, using the branch name at the bottom left.');
    }
    const ignoring = fs.existsSync(path.join(m.root, '.gitignore')); let files = [], count = 0;
    if (first) {
      const tmp = await fsp.mkdtemp(path.join(m.app.getPath('temp'), 'tinker-plan-'));
      try {
        await git(['init', '-q', '--bare', tmp], { cwd: tmp }); await fsp.writeFile(path.join(tmp, 'ignore'), ignoring ? '' : IGNORE);
        files = (await git(['--git-dir', tmp, '--work-tree', m.root, '-c', 'core.bare=false', '-c', 'core.excludesFile=' + path.join(tmp, 'ignore'), 'ls-files', '-o', '-z', '--exclude-standard'])).split('\0').filter(Boolean);
      } finally { await fsp.rm(tmp, { recursive: true, force: true }); }
      for (const f of files.slice(0, 20000)) {
        const st = await fsp.lstat(path.join(m.root, f)).catch(() => null); if (!st?.isFile()) continue;
        const why = st.size >= 100 * MB ? 'too big for GitHub' : st.size >= 50 * MB ? `very large, ${Math.round(st.size / MB)} MB` : RISKY.test(f) ? 'may hold a password or key' : st.size < 3e5 && count++ < 3000 && SECRET.test(await fsp.readFile(path.join(m.root, f), 'utf8').catch(() => '')) ? 'looks like it holds a password or key' : '';
        if (why) risks.push({ path: f, why });
      }
    } else {      // everything already committed goes too, including files deleted since
      const all = await git(['rev-list', '--objects', 'HEAD']), info = await git(['cat-file', '--batch-check=%(objecttype) %(objectsize) %(rest)'], { input: all }), had = new Set();
      for (const l of info.split('\n')) {
        const x = l.match(/^blob (\d+) (.+)$/); if (!x || had.has(x[2])) continue;
        const why = +x[1] >= 100 * MB ? 'too big for GitHub' : RISKY.test(x[2]) ? 'may hold a password or key' : ''; if (why) { had.add(x[2]); risks.push({ path: x[2], why }); }
      }
    }
    const waiting = first ? 0 : (await git(['status', '--porcelain', '-z', '--no-renames'])).split('\0').filter(Boolean).length;
    return { first, repo, ignoring, waiting, files: files.length, risks: risks.slice(0, 200), name: path.basename(m.root).normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^[-.]+|-+$/g, '').slice(0, 100) || 'project' };
  }
  async function firstCommit(leave) {
    await known(); if (!await git.is(['rev-parse', '--git-dir'])) await git(['init', '-q', '-b', 'main']);
    const file = path.join(m.root, '.gitignore'), had = await fsp.readFile(file, 'utf8').catch(() => null);
    const more = leave.length ? '\n# Kept on this Mac only\n' + leave.map(ignoreLine).join('\n') + '\n' : '';
    if (had === null) await fsp.writeFile(file, IGNORE + more, { flag: 'wx' }); else if (more) await fsp.writeFile(file, had.replace(/([^\n])$/, '$1\n') + more);
    if (leave.length) await git(['rm', '-r', '--cached', '-q', '--ignore-unmatch', '--', ...leave.map(literal)]);
    await git(['add', '-A', '--', '.']); await git(['commit', '-q', '-m', 'First version']);
  }
  const push = async () => {
    const b = await branchNow(); if (!b) throw new Error('You aren’t on a branch. Choose one from the bottom left, then push.');
    if (!await born()) throw new Error('Commit something first, then push.');
    const r = await remoteOf(b); if (!r) throw new Error('NO_REMOTE');
    await git.hush(); await git([...await creds(), 'push', '-u', '--', r.name, `refs/heads/${b}:refs/heads/${b}`], { net: true }); may = true; dead = false; last = Date.now();
  };

  const clash = conflicts(m, git, { known, branchNow, remoteOf, upstream });
  return {
    api: {
      ...clash.api,
      /* signing in */
      async githubState(check) {
        if (check && (!me() || me().expired || me().login && check === 'verify')) {
          const h = await helper(), s = h && await saved(h, me()?.stored ? me().login : '');
          if (s) try { const w = await person(s.token); keep({ ...w, stored: !!me()?.stored && me().login === w.login, own: !!me()?.own }); } catch (e) { if (e.status === 401 && me()) keep({ ...me(), expired: true }); else if (e.status !== 401 && me()) return state(); }
          else keep(null);
        }
        return state();
      },
      githubOpen(what) { if (Object.hasOwn(PAGES, what)) return m.shell.openExternal(PAGES[what]); },
      async githubToken(text, everywhere) {
        const key = String(text).trim(); if (!/^[\w.-]{20,1000}$/.test(key)) throw new Error('That doesn’t look like a token. It is one long word, often starting with ghp_.');
        if (everywhere === true && mac && (await helper())?.length) await git(['config', '--global', 'credential.helper', 'osxkeychain'], { cwd: os.homedir() });
        return signIn(key);
      },
      async githubCode() {
        if (!CLIENT) throw new Error('This way of signing in isn’t available yet. Use a token.');
        const d = await form('/login/device/code', { client_id: CLIENT, scope: 'repo' }).catch(() => { throw new Error('Couldn’t reach GitHub. Check your internet connection, then try again.'); });
        if (!/^[\w-]{4,20}$/.test(d.user_code || '') || !d.device_code) throw new Error('Couldn’t start signing in. Try again in a few minutes.');
        asking = { device: d.device_code, code: d.user_code, every: Math.max(+d.interval || 5, API === WEB ? .2 : 5), ends: Date.now() + (+d.expires_in || 900) * 1000 };
        return { code: d.user_code };
      },
      async githubCodeWait() {
        const mine = asking; if (!mine) throw new Error('STOPPED');
        for (;;) {
          await wait(mine.every * 1000); if (asking !== mine) throw new Error('STOPPED');
          if (Date.now() > mine.ends) throw new Error('That code has run out. Get a new one.');
          const d = await form('/login/oauth/access_token', { client_id: CLIENT, device_code: mine.device, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }).catch(() => ({ error: 'authorization_pending' }));
          if (asking !== mine) throw new Error('STOPPED');
          if (d.access_token) { asking = null; return signIn(String(d.access_token)); }
          if (d.error === 'slow_down') mine.every += API === WEB ? .2 : 5;
          else if (d.error !== 'authorization_pending') { asking = null; throw new Error({ expired_token: 'That code has run out. Get a new one.', access_denied: 'You chose Cancel on GitHub, so Tinker isn’t signed in.' }[d.error] || 'GitHub didn’t finish signing you in. Try again, or use a token.'); }
        }
      },
      githubCodeStop() { asking = null; },
      githubCodeCopy() { if (asking) clipboard.writeText(asking.code); },
      async githubSignOut() {
        const w = me(); if (!w?.stored) return state();
        await git([...await helper() || [], 'credential', 'reject'], { cwd: os.homedir(), input: lines({ username: w.login }), limit: 60000 });
        keep(null); return state();
      },
      githubIdentity: () => { const w = me(); return w?.id ? { name: w.name || w.login, email: `${w.id}+${w.login}@users.noreply.github.com` } : null; },

      /* copying */
      async githubRepos() {
        const all = [];
        for (let page = 1; page <= 10; page++) {
          const { data } = await api('GET', `/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member&page=${page}`).catch(refused);
          for (const r of data) if (OWNER.test(r.owner?.login) && NAME.test(r.name)) all.push({ full: `${r.owner.login}/${r.name}`, hidden: !!r.private, at: r.pushed_at || '', about: String(r.description || '').slice(0, 200) });
          if (data.length < 100) break;
        }
        const { data } = await api('GET', '/user/repository_invitations?per_page=50').catch(() => ({ data: [] }));
        const asked = data.filter(i => i.repository && !i.expired && OWNER.test(i.repository.owner?.login) && NAME.test(i.repository.name)).map(i => ({ full: `${i.repository.owner.login}/${i.repository.name}`, hidden: !!i.repository.private, invite: +i.id, by: String(i.inviter?.login || '') }));
        return [...asked, ...all];
      },
      githubAccept: id => api('PATCH', '/user/repository_invitations/' + Math.trunc(+id)).then(() => {}, refused),
      copyLink: text => { const l = readLink(text); return l && { label: l.owner ? `${l.owner}/${l.name}` : l.url, name: l.name }; },
      copyPlace: () => short(place()),
      async copyChoose() {
        const r = await m.dialog.showOpenDialog(m.win, { properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Choose', defaultPath: place() });
        if (!r.canceled) { into = r.filePaths[0]; m.state.copyInto = into; m.saveState(); } return short(place());
      },
      async copyStart(text) {
        const l = readLink(text); if (!l) throw new Error('That isn’t a link Tinker can copy. Paste one like https://github.com/owner/name.');
        if (copying) throw new Error('Another project is still being copied.');
        const to = path.join(await fsp.realpath(place()), l.name), mine = copying = { to };
        try {
          // Making the folder first means only a folder that wasn't there before is ever cleaned up.
          try { await fsp.mkdir(to); } catch (e) { if (e.code === 'EEXIST') return { exists: to, name: l.name, where: short(path.dirname(to)) }; throw new Error(/EACCES|EPERM|EROFS/.test(e.code) ? 'Tinker isn’t allowed to put things there. Choose another place.' : e.message); }
          mine.made = true; let tail = '', told = 0;
          const url = l.ssh && me() && !me().expired ? `${GITHUB}${l.owner}/${l.name}.git` : l.url;
          await git([...await creds(), 'clone', '--progress', '--', url, to], { cwd: path.dirname(to), net: true, started: p => { mine.p = p; if (mine.stop) p.halt(); }, progress: d => {
            tail = (tail + d).slice(-300); const x = [...tail.matchAll(/(Receiving objects|Resolving deltas|Updating files):\s+(\d+)%/g)].pop(); if (!x || Date.now() - told < 80) return; told = Date.now();
            m.send('copyProgress', Math.round({ Receiving: 0, Resolving: 80, Updating: 90 }[x[1].split(' ')[0]] + x[2] * { Receiving: .8, Resolving: .1, Updating: .1 }[x[1].split(' ')[0]]));
          } });
          if (mine.stop) throw new Error('STOPPED');
          mine.made = false; return { path: to };
        } finally { if (mine.made) await fsp.rm(to, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); copying = null; }
      },
      copyStop() { if (copying) { copying.stop = true; copying.p?.halt(); } },

      /* putting on GitHub */
      publishPlan: plan,
      async publish({ name, open, leave = [] }) {
        if (!NAME.test(name)) throw new Error('Use only letters, numbers, dots, dashes and underscores in the name.');
        const p = await plan(), out = leave.filter(f => p.risks.some(r => r.path === f));
        if (p.risks.some(r => r.why === 'too big for GitHub' && !(p.first && out.includes(r.path)))) throw new Error(p.first ? 'A file is too big for GitHub, which stops at 100 MB. Leave it out, then try again.' : 'An earlier commit holds a file that is too big for GitHub, which stops at 100 MB. Ask your teacher or a teammate for help taking it out of the history.');
        if (!await token()) throw new Error('SIGN_IN');
        if (p.first) await firstCommit(out);
        const { data } = await api('POST', '/user/repos', { name, private: open !== true }).catch(e => { if (e.status === 422 && /already exists/.test(e.said)) throw new Error(`You already have a project called ${name} on GitHub. Choose another name.`); return refused(e); });
        const owner = data?.owner?.login, made = data?.name; if (!OWNER.test(owner || '') || !NAME.test(made || '')) throw new Error('GitHub’s answer made no sense. Look on github.com to see whether the project was made.');
        await git(['remote', 'add', '--', 'origin', `${GITHUB}${owner}/${made}.git`]);
        await push(); return { full: `${owner}/${made}`, waiting: p.waiting };
      },
      async githubInvite(user) {
        const r = await remoteOf(await branchNow()), who = String(user).trim().replace(/^@/, ''); if (!r?.owner) throw new Error('This project isn’t on GitHub yet.');
        if (!OWNER.test(who)) throw new Error('That isn’t a GitHub username. Ask your teammate for the name on their GitHub page.');
        const { status } = await api('PUT', `/repos/${r.owner}/${r.repo}/collaborators/${who}`, { permission: 'push' }).catch(e => { if (e.status === 404) throw new Error(`Couldn’t invite ${who}. Check the spelling, and that you own this project.`); if (e.status === 403) throw new Error('Only the person who owns this project can invite people.'); return refused(e); });
        return status === 204 ? `${who} is already in this project.` : `Invited ${who}. They get an email with a link to accept.`;
      },
      async githubView() { const r = await remoteOf(await branchNow()); if (!r?.owner) throw new Error('This project isn’t on GitHub.'); await m.shell.openExternal(`${GITHUB}${r.owner}/${r.repo}`); },

      /* every day */
      // What the Git view shows beyond `gitStatus`.
      async gitExtra() {
        const b = await branchNow(), [r, merge, head] = await Promise.all([remoteOf(b), clash.state(), git.ask(['rev-parse', '-q', '--verify', 'HEAD'])]);
        return { github: r?.owner ? `${r.owner}/${r.repo}` : '', merge, head, you: me()?.expired ? '' : me()?.login || '' };
      },
      gitPush: push,
      // Joins, never rewrites. Says what stands in the way instead of touching work that isn't committed.
      async gitPull() {
        if ((await clash.state())) throw new Error('Finish or cancel the pull that is already under way first.');
        const b = await branchNow(); if (!b) throw new Error('You aren’t on a branch. Choose one from the bottom left, then pull.');
        const r = await remoteOf(b); if (!r) throw new Error('NO_REMOTE');
        await git.hush(); await git([...await creds(), 'fetch', '--no-recurse-submodules', '--', r.name], { net: true }); may = true; dead = false; last = Date.now();
        const up = await upstream(b, r.name); if (!up) throw new Error('This branch isn’t on GitHub yet, so there is nothing to pull. Push it to put it there.');
        const has = await born(), [mine, theirs] = has ? (await git(['rev-list', '--left-right', '--count', `HEAD...${up}`])).trim().split(/\s+/).map(Number) : [0, 1];
        if (!theirs) return { got: 0 };
        const changed = (await git(['status', '--porcelain', '-z', '--untracked-files=no', '--ignore-submodules=dirty', '--no-renames'])).split('\0').filter(Boolean).length;
        const top = await git.ask(['rev-parse', '--show-toplevel']), tracked = new Set((await git(['ls-files', '-z'], { cwd: top })).split('\0').map(f => f.toLowerCase())), over = [];
        const coming = (await git(has ? ['diff', '--name-only', '--no-renames', '--diff-filter=A', '-z', 'HEAD', up, '--'] : ['ls-tree', '-r', '-z', '--name-only', '--full-tree', up], { cwd: top })).split('\0').filter(Boolean);
        for (const f of coming) if (!tracked.has(f.toLowerCase()) && await fsp.lstat(path.join(top, f)).then(() => true, () => false)) over.push(f);
        // Git would replace an ignored file without a word.
        for (const f of over) if (await git.is(['check-ignore', '-q', '--', f], { cwd: top })) throw new Error(`Your teammate added ${f}, and you have your own ${path.basename(f)} that Git leaves out. Rename yours, then pull again.`);
        if (changed || over.length) return { uncommitted: changed + over.length };
        if (mine) await known();
        try { await git(['merge', '--no-edit', '--ff', '--commit', '--no-squash', '--no-autostash', up]); } catch (e) {
          const s = await clash.state(); if (!s) throw e;
          return { got: theirs, clashes: s.files.length };
        }
        return { got: theirs, joined: !!mine };
      },
      async gitLog(count) {
        const n = Math.min(500, Math.max(1, Math.trunc(count) || 20)); if (!await born()) return { list: [], more: false };
        const up = await git.ask(['rev-parse', '-q', '--verify', '@{upstream}']), own = up ? new Set((await git.ask(['rev-list', '--max-count=500', `${up}..HEAD`])).split('\n')) : null;
        const list = (await git(['log', '-z', '-n', String(n + 1), '--format=%H%x1f%an%x1f%aI%x1f%s%x1f%P'])).split('\0').filter(Boolean).map(l => { const [id, who, at, text, up] = l.split('\x1f'); return { id, who, at, text, joins: up.includes(' '), here: !!own?.has(id) }; });
        return { list: list.slice(0, n), more: list.length > n };
      },
      async gitCommitFiles(id) {
        if (!/^[0-9a-f]{40,64}$/.test(id)) throw new Error('No such commit.');
        const first = await git.ask(['rev-parse', '-q', '--verify', id + '^1']), out = (await git(['diff-tree', '-r', '-z', '--no-commit-id', '--name-status', '--no-renames', ...(first ? [first] : ['--root']), id])).split('\0').filter(Boolean), files = [];
        for (let i = 0; i + 1 < out.length; i += 2) files.push({ path: out[i + 1], kind: { A: 'new', D: 'deleted' }[out[i][0]] || 'changed' }); return files.slice(0, 1000);
      },
      async gitCommitFile(id, file) {
        if (!/^[0-9a-f]{40,64}$/.test(id)) throw new Error('No such commit.');
        const get = async at => { const b = await git(['cat-file', 'blob', `${at}:${file}`], { buffer: true }).catch(() => Buffer.alloc(0)); if (b.includes(0) || b.length > 5e6) throw new Error('This isn’t a text file, so its changes can’t be shown.'); return b.toString().replace(/\r\n?/g, '\n'); };
        return { before: await get(id + '^1'), after: await get(id) };
      },
    },
    menu: { File: [['Copy from GitHub…', undefined, 'copyFromGithub'], ['Put on GitHub…', undefined, 'putOnGithub'], ['Open on GitHub', undefined, 'openOnGithub'], ['GitHub Account…', undefined, 'github']] },
    folder(root) { git.stop(); may = dead = false; last = 0; clearInterval(timer); if (root) { timer = setInterval(look, Math.min(EVERY, 15000)); setTimeout(look, 1500); } },
    quit() { asking = null; clearInterval(timer); git.stop(); if (copying?.made) try { fs.rmSync(copying.to, { recursive: true, force: true, maxRetries: 3 }); } catch {} },
  };
};
