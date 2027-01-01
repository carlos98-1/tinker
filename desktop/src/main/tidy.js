// Tidy Up Code: spacing, indentation and line breaks, by the tools professionals use. What the code does never changes.
import { createFormatter } from '@wasm-fmt/ruff_fmt/factory';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export default m => {
  let ruff = null, web = null;
  const python = text => (ruff ??= createFormatter(fs.readFileSync(path.join(m.dir, 'tidy/python.wasm')))).format(text, 'file.py', { quote_style: 'preserve' });
  async function java(text) {
    const home = await m.tools.jdk(); if (!home) return { problem: 'java' };
    const env = { ...process.env }; for (const k of ['CLASSPATH', 'JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS']) delete env[k];
    const open = ['api', 'code', 'file', 'parser', 'tree', 'util'].map(p => `--add-exports=jdk.compiler/com.sun.tools.javac.${p}=ALL-UNNAMED`);
    return new Promise(ok => {
      const c = spawn(path.join(home, 'bin/java'), [...open, '-XX:TieredStopAtLevel=1', '-Xmx512m', '-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-jar', path.join(m.dir, 'tidy/java.jar'), '--aosp', '--skip-removing-unused-imports', '--skip-sorting-imports', '--skip-reflowing-long-strings', '-'], { cwd: m.dir, env });
      let out = '', err = ''; const timer = setTimeout(() => c.kill('SIGKILL'), 20000);
      c.stdout.setEncoding('utf8').on('data', s => { out += s; }); c.stderr.setEncoding('utf8').on('data', s => { if (err.length < 1e4) err += s; }); c.stdin.on('error', () => {});
      c.on('error', () => { clearTimeout(timer); ok({ problem: 'java' }); });
      c.on('close', code => { clearTimeout(timer); const line = err.match(/^<stdin>:(\d+):\d+: error/m); ok(code === 0 && out ? { text: out } : line ? { problem: 'broken', line: +line[1] } : { problem: /UnsupportedClassVersionError/.test(err) ? 'old' : 'failed' }); });
      c.stdin.end(text);
    });
  }
  return {
    menu: { Edit: [['Tidy Up Code', 'Shift+Alt+F', 'tidy']] },
    api: {
      async tidy(ext, text) {
        if (typeof text !== 'string' || text.length > 5e5) return { problem: 'big' };
        if (ext === 'java') return java(text);
        try {
          if (ext === 'py') return { text: python(text) };
          if (!['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'css', 'html', 'htm', 'json', 'md'].includes(ext)) return { problem: 'kind' };
          web ??= require(path.join(m.dir, 'main/pretty.js')); return { text: await web.pretty(ext, text) };
        } catch (e) {
          const at = String(e?.message ?? e).match(/byte range (\d+)/); return { problem: 'broken', line: at ? Buffer.from(text).subarray(0, +at[1]).toString().split('\n').length : e?.loc?.start?.line };
        }
      },
    },
  };
};
