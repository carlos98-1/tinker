// Works out the command that installs a Python library for the Python that runs the person's programs.
import { execFile } from 'node:child_process';

export default m => ({
  api: {
    async pipCommand(name) {
      if (!/^[A-Za-z0-9][\w.-]{0,80}$/.test(String(name))) throw new Error('That isn’t the name of a library.');
      const exe = await m.tools.python(); if (!exe) throw new Error('Python isn’t installed on this Mac. Get it free from python.org, then try again.');
      // Homebrew's Python asks for libraries to go in a folder of your own, and wants to be told that it is meant.
      const managed = await new Promise(ok => execFile(exe, ['-c', "import os,sys,sysconfig;print(sys.prefix==sys.base_prefix and os.path.exists(os.path.join(sysconfig.get_path('stdlib'),'EXTERNALLY-MANAGED')))"], { timeout: 8000 }, (e, out) => ok(String(out).trim() === 'True')));
      return `python3 -m pip install ${managed ? '--user --break-system-packages ' : ''}${name}`;
    },
  },
});
