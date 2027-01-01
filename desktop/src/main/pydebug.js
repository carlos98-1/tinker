// Python's debugger writes the variables to a private file each time it stops (python/charts/tinker_debug.py). The page asks for them here.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export default m => {
  let dir = null;
  function prepare() {
    if (dir && fs.existsSync(dir)) return;
    const near = path.dirname(m.tempDir());
    for (const n of fs.readdirSync(near)) { const pid = +n.match(/^tinker-vars-(\d+)-/)?.[1]; if (pid && pid !== process.pid) try { process.kill(pid, 0); } catch (e) { if (e.code === 'ESRCH') fs.rmSync(path.join(near, n), { recursive: true, force: true }); } }
    dir = fs.realpathSync(fs.mkdtempSync(path.join(near, `tinker-vars-${process.pid}-`)));
  }
  const file = () => path.join(dir, 'state');
  // Where Watch It Run leaves a recording. Its name is made up by the page.
  m.watchFile = name => dir && /^[a-z0-9]{6,20}$/.test(name) ? path.join(dir, 'watch-' + name) : null;
  return {
    menu: { Run: [['Watch It Run', 'F6', 'watch']] },
    env() { try { prepare(); return { TINKER_VARS: file() }; } catch { return {}; } },
    api: {
      async watchRead(name) {
        const f = m.watchFile(name); if (!f) return null;
        try { if ((await fsp.stat(f)).size > 5e7) return null; } catch { return null; }
        try { return JSON.parse(await fsp.readFile(f, 'utf8')); } catch { return { steps: [], out: '' }; } finally { await fsp.rm(f, { force: true }); }
      },
      // Taken away once read, so an old stop is never mistaken for a new one.
      async pyVars() {
        if (!dir) return null;
        try { if ((await fsp.stat(file())).size > 2e7) return null; const s = JSON.parse(await fsp.readFile(file(), 'utf8')); return s; } catch { return null; } finally { await fsp.rm(file(), { force: true }); }
      },
    },
    quit() { if (dir) fs.rmSync(dir, { recursive: true, force: true }); dir = null; },
  };
};
