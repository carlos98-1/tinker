// Runs Git for the GitHub features: never through a shell, never asking anything in a hidden window, and always possible to stop.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';

const clean = t => t.replace(/(\w+:\/\/)[^/@\s]+@/g, '$1');          // no passwords from addresses in messages
let found = null;
// On a Mac without Apple's tools, /usr/bin/git only opens an "install this" window, so it isn't started then.
const program = () => found ??= (async () => {
  if (process.platform !== 'darwin' || await new Promise(ok => execFile('/usr/bin/xcode-select', ['-p'], e => ok(!e)))) return 'git';
  return ['/opt/homebrew/bin/git', '/usr/local/bin/git'].find(p => fs.existsSync(p)) || null;
})();
const env = extra => {
  const e = { ...process.env, PATH: `${process.env.PATH}:/opt/homebrew/bin:/usr/local/bin`, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', GIT_OPTIONAL_LOCKS: '0', GCM_INTERACTIVE: 'never', GIT_MERGE_AUTOEDIT: 'no', GIT_EDITOR: 'true', LC_MESSAGES: 'C', ...extra };
  if (e.LC_ALL) { e.LANG = e.LC_ALL; delete e.LC_ALL; }               // Git's words are recognised in English
  return e;
};
export function runner(m) {
  const going = new Set(), kill = p => { try { process.kill(-p.pid, 'SIGTERM'); } catch {} };
  // `net` marks work that talks to a server: stopped when the folder or the window closes.
  async function git(args, { cwd = m.root, input, buffer, net, quiet, limit = 0, progress, started, extra } = {}) {
    if (!cwd) throw new Error('Open a folder first.');
    const exe = await program(); if (!exe) { found = null; throw new Error('Git isn’t installed yet. Type "git" in the terminal and your Mac will offer to install it.'); }
    // ssh must not wait for a password nobody can see. The person's own ssh command is kept.
    const ssh = net ? { GIT_SSH_COMMAND: `${process.env.GIT_SSH_COMMAND || await git.ask(['config', 'core.sshCommand'], { cwd }) || 'ssh'} -o BatchMode=yes -o ConnectTimeout=15` } : {};
    return new Promise((ok, no) => {
      const p = spawn(exe, [...(net ? ['-c', 'http.lowSpeedLimit=1000', '-c', 'http.lowSpeedTime=30'] : []), ...args], { cwd, detached: true, env: env({ ...ssh, ...extra }) });
      const out = []; let err = '', size = 0, stopped = '', done = false;
      const timer = limit && setTimeout(() => { stopped = 'timed out'; kill(p); }, limit);
      const end = fn => { if (done) return; done = true; clearTimeout(timer); going.delete(p); fn(); };
      p.net = net; p.quiet = quiet; going.add(p); p.halt = () => { stopped = 'STOPPED'; kill(p); }; started?.(p);
      p.stdout.on('data', d => { size += d.length; if (size > 6e7) { stopped = 'That is too much for Tinker to read.'; kill(p); } else out.push(d); });
      p.stderr.setEncoding('utf8'); p.stderr.on('data', d => { err = (err + d).slice(-20000); progress?.(d); });
      p.on('error', e => end(() => no(new Error(e.message))));
      p.on('close', code => end(() => { const all = Buffer.concat(out); if (!stopped && code === 0) ok(buffer ? all : all.toString()); else no(Object.assign(new Error(stopped || clean((err || all.toString() || `git stopped (${code})`).trim())), { out: clean(all.toString()) })); }));
      p.stdin.on('error', () => {}); p.stdin.end(input ?? '');
    });
  }
  // Waits for a quiet fetch to let go of the project before something the person asked for.
  git.hush = async () => { const l = [...going].filter(p => p.quiet); for (const p of l) p.halt(); await Promise.all(l.map(p => p.exitCode === null && p.signalCode === null ? new Promise(r => p.once('close', r)) : 0)); };
  git.stop = () => { for (const p of going) if (p.net) p.halt(); };
  git.is = (...a) => git(...a).then(() => true, () => false);
  git.ask = (...a) => git(...a).then(t => t.trim(), () => '');
  return git;
}
