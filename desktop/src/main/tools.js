// Finds the person's own Python and Java. An app opened from the Dock doesn't get the PATH their terminal has.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const run = (cmd, args, opt = {}) => new Promise(ok => execFile(cmd, args, { timeout: 8000, ...opt }, (e, out) => ok(e ? '' : String(out))));
let shellPath = null;
export const userPath = () => shellPath ??= (async () => {
  const sh = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
  const out = await run(sh, ['-lc', 'printf "\\n@@%s@@" "$PATH"']);
  return [out.match(/@@(.*)@@/s)?.[1], process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(':');
})();
const onPath = async (name, skip = () => false) => (await userPath()).split(':').map(d => path.join(d, name)).find(p => { try { fs.accessSync(p, fs.constants.X_OK); return !skip(p); } catch { return false; } }) || null;
// On a Mac without Java or Python, /usr/bin/java and /usr/bin/python3 only open an "install this" window, so they are never started blindly.
const stub = p => process.platform === 'darwin' && p.startsWith('/usr/bin/');
let jdkHome = null;
// The folder holding bin/java and bin/javac, or null. Looks again each time until one is found.
export async function jdk() {
  if (jdkHome && fs.existsSync(jdkHome + '/bin/javac')) return jdkHome;
  const tries = [process.env.JAVA_HOME];
  const p = await onPath('javac', stub); if (p) tries.push(path.dirname(path.dirname(fs.realpathSync(p))));
  if (process.platform === 'darwin') tries.push((await run('/usr/libexec/java_home', [])).trim());
  tries.push('/opt/homebrew/opt/openjdk', '/usr/local/opt/openjdk');
  return jdkHome = tries.map(d => d?.replace(/\/+$/, '')).find(d => d && fs.existsSync(d + '/bin/javac')) || null;
}
export async function python() {
  const p = await onPath('python3', stub); if (p) return p;
  if (process.platform === 'darwin' && (await run('/usr/bin/xcode-select', ['-p'])).trim()) return '/usr/bin/python3';
  return null;
}
