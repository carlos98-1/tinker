// What the Java engine lacks, filled in around the user's code.
import { load } from '@live-codes/java-wasm/dist/teavm/compiler.wasm-runtime.js';

// The engine has no System.exit, and its System.in waits until a whole buffer is full, so Scanner would hang.
// Each package gets a small hidden class that fills both gaps. The stand-in names are the same length as the
// real ones, so columns in error messages stay right.
export const LAUNCH = 'TinkerLaunch__';
export const helper = pkg => `${pkg ? `package ${pkg};` : ''}
class Stdin__ extends java.io.InputStream {
  static final java.io.InputStream I = new Stdin__();
  static void xit(int code) { throw new Error("TinkerExit:" + code); }
  @Override public int read() throws java.io.IOException { return System.in.read(); }
  @Override public int read(byte[] b, int off, int len) throws java.io.IOException {
    int n = 0;
    while (n < len) {
      int c = System.in.read();
      if (c < 0) return n == 0 ? -1 : n;
      b[off + n++] = (byte) c;
      if (c == 10) break;
    }
    return n;
  }
}
`;
// Character 1 on the error stream tells the page that the program failed.
export const launcher = (pkg, cls) => `${pkg ? `package ${pkg};` : ''}
public class ${LAUNCH} {
  public static void main(String[] args) {
    try { ${cls}.main(args); }
    catch (Throwable t) {
      String m = t.getMessage();
      if (m != null && m.startsWith("TinkerExit:")) { if (!m.equals("TinkerExit:0")) System.err.print((char) 1); return; }
      System.err.print((char) 1);
      System.err.print("Exception in thread \\"main\\" ");
      t.printStackTrace();
    }
  }
}
`;
// Leaves strings and comments alone. tinker.io.Scanner is also as long as java.util.Scanner.
export const swap = (text, ownScanner) => {
  const uses = !ownScanner && /\bScanner\b/.test(text);
  return text.replace(/"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/.*|\/\*[\s\S]*?\*\/|(?<![\w$.])(?:System\.(in|exit)(?![\w$])|(java\.util\.Scanner)\b|(import\s+java\.util\.\*\s*;))/g,
    (m, name, scanner, all) => name === 'in' ? 'Stdin__.I' : name === 'exit' ? 'Stdin__.xit' : uses && scanner ? 'tinker.io.Scanner' : uses && all ? all + ' import tinker.io.Scanner;' : m);
};
export const unswap = text => text.replace(/Stdin__\.I\b/g, 'System.in').replace(/Stdin__\.xit\b/g, 'System.exit').replace(/tinker\.io\.Scanner/g, 'java.util.Scanner');
// Lines of a stack trace that are about the engine, not the user's code.
export const HIDE = /^\tat (?:org\.teavm\.|tinker\.io\.|.*TinkerLaunch__).*\n?/gm;

// Bad array indexes, null and wrong casts stop the WebAssembly program directly. Name them the way Java does.
const CRASHES = [
  [/call stack|recursion/i, 'java.lang.StackOverflowError'], [/null/i, 'java.lang.NullPointerException'],
  [/cast/i, 'java.lang.ClassCastException'], [/bounds|out of range/i, 'java.lang.ArrayIndexOutOfBoundsException'],
];
let finder = null;
export async function describeCrash(e, module, base) {
  const name = CRASHES.find(([r]) => r.test(e?.message || ''))?.[1];
  const text = `Exception in thread "main" ${name || e?.message || e}\n`;
  try {
    const at = [...String(e.stack).matchAll(/wasm-function\[\d+\]:0x([0-9a-f]+)/g)].map(m => parseInt(m[1], 16));
    finder ??= (await load(base + 'compiler.wasm-deobfuscator.wasm')).instance.exports;
    const make = finder.createForModule.value ?? finder.createForModule;
    return text + [...make(module).deobfuscate(at)]
      .filter(f => f.file && !/^(java|org\.teavm|tinker\.io)\./.test(f.className) && !f.className.includes(LAUNCH)).slice(0, 12)
      .map(f => `\tat ${f.className}.${f.method}(${f.file}:${f.line})\n`).join('');
  } catch (x) { console.warn('No line number for this crash', x); return text; }
}
