// Runs Tinker's Java debugger (java/Debugger.java) with the person's own Java, and passes messages between it and the page.
// The student's program itself runs in the terminal and connects to the debugger, which listens on 127.0.0.1 only.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const NONE = 'Java isn’t installed on this Mac. Get it free from adoptium.net, then try again.';
const plain = s => typeof s === 'string' && s.length < 2000 && !/[\t\r\n\0]/.test(s);
const lines = l => Array.isArray(l) && l.length < 10000 && l.every(n => Number.isInteger(n) && n > 0);
const run = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, { timeout: 60000 }, (e, o, err) => e ? no(new Error(err || e.message)) : ok(o)));

export default m => {
  let now = null, count = 0, building = null;
  // Compiled once for each version of Java, so later starts are quick.
  async function helper(home) {
    const src = path.join(m.dir, 'java', 'Debugger.java'), code = await fsp.readFile(src);
    const key = createHash('sha1').update(code).update(home).update(await fsp.readFile(home + '/release').catch(() => '')).digest('hex').slice(0, 12);
    const all = m.app.getPath('userData'), dir = path.join(all, 'jdebug-' + key);
    if (fs.existsSync(dir)) return dir;
    for (const f of await fsp.readdir(all)) if (f.startsWith('jdebug-')) await fsp.rm(path.join(all, f), { recursive: true, force: true });
    const tmp = dir + '.new'; await fsp.mkdir(tmp, { recursive: true });
    await run(home + '/bin/javac', ['-encoding', 'UTF-8', '-nowarn', '-d', tmp, src]).catch(e => { console.error(e.message); throw new Error('This copy of Java can’t be used for debugging. Get a full one free from adoptium.net, then try again.'); });
    await fsp.rename(tmp, dir); return dir;
  }
  // The short name when typing it in a terminal runs this same Java, otherwise where it is.
  async function named(tool, home) {
    const real = p => { try { return fs.realpathSync(p); } catch { return ''; } }, want = real(home + '/bin/' + tool);
    const p = (await m.tools.userPath()).split(':').map(d => path.join(d, tool)).find(p => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; } });
    if (p && real(p) === want) return tool;
    if (p === '/usr/bin/' + tool && process.platform === 'darwin' && !process.env.JAVA_HOME && real((await run('/usr/libexec/java_home', []).catch(() => '')).trim() + '/bin/' + tool) === want) return tool;
    return home + '/bin/' + tool;
  }
  function stop(s = now) {
    if (!s || s.stopping) return; s.stopping = true;
    s.child.stdin.end('stop\n');                                  // ends the student's program, then itself
    s.timer = setTimeout(() => s.child.kill('SIGKILL'), 1500);
  }
  const say = (id, ...words) => { if (now?.id === id && !now.stopping) now.child.stdin.write(words.join('\t') + '\n'); };
  return {
    api: {
      async jdebugStart({ name, points, watch } = {}) {
        if (!m.root) throw new Error('No folder is open.');
        if (!plain(name) || !/^[^\s/\\-][^\s/\\]*$/.test(name)) throw new Error('Java class names can’t have spaces. Rename the file, then try again.');
        if (watch !== undefined && !m.watchFile(watch)) throw new Error('Not allowed.');
        if (!Array.isArray(points) || !points.every(p => plain(p?.src) && lines(p.lines))) throw new Error('Not allowed.');
        const home = await m.tools.jdk(); if (!home) throw new Error(NONE);
        const root = m.root, dir = await (building ||= helper(home).finally(() => { building = null; }));
        if (now) { const gone = now.gone; stop(); await gone; }
        if (m.root !== root) throw new Error('The folder was closed.');
        const out = path.join(m.tempDir(), 'debug'), file = out + '.args';
        const s = { id: ++count, child: spawn(home + '/bin/java', ['-Xshare:auto', '-XX:TieredStopAtLevel=1', '-Xmx256m', '-cp', dir, 'Debugger', out, name, ...(watch ? [m.watchFile(watch)] : [])], { stdio: ['pipe', 'pipe', 'ignore'] }) };
        now = s; let rest = '', port;
        const listening = new Promise(ok => { port = ok; });
        s.gone = new Promise(ok => {
          const end = () => { if (s.over) return; s.over = true; clearTimeout(s.timer); if (now === s) now = null; port(0); m.send('jdebug', s.id, { event: 'end' }); ok(); };
          s.child.on('error', end); s.child.on('close', end);
        });
        s.child.stdin.on('error', () => {});
        s.child.stdout.setEncoding('utf8').on('data', d => {
          const l = (rest + d).split('\n'); rest = l.pop();
          for (const t of l) { let e; try { e = JSON.parse(t); } catch { continue; } if (e.event === 'listening') port(e.port); else m.send('jdebug', s.id, e); }
        });
        for (const p of points) say(s.id, 'points', p.src, p.lines.join(','));
        const at = await listening; if (!Number.isInteger(at) || !at) { stop(s); throw new Error('The debugger could not start. Try again.'); }
        await fsp.rm(out, { recursive: true, force: true }); await fsp.mkdir(out, { recursive: true });
        // Java reads its longer options from this file, which keeps the command in the terminal short.
        await fsp.writeFile(file, `-agentlib:jdwp=transport=dt_socket,address=127.0.0.1:${at}\n-cp "${out.replace(/["\\]/g, '\\$&')}"\n`);
        return { id: s.id, out, file, javac: await named('javac', home), java: await named('java', home) };
      },
    },
    messages: {
      jdebugGo: (id, k) => { if (['c', 'n', 's', 'r'].includes(k)) say(id, 'go', k); },
      jdebugPoints: (id, src, l) => { if (plain(src) && lines(l)) say(id, 'points', src, l.join(',')); },
      jdebugAsk: (id, seq, what, i, limit = 100) => { if (['frame', 'kids'].includes(what) && [seq, i, limit].every(n => Number.isInteger(n) && n >= 0)) say(id, what, seq, i, limit); },
      jdebugEnd: id => { if (now?.id === id) stop(); },
    },
    folder: () => stop(), quit: () => stop(),
  };
};
