// Split "a 'b c' d\ e" the way a terminal does.
export function splitArgs(s) {
  const out = []; let cur = '', has = false, q = '';
  // iPhones type curly quotes and long dashes; treat them as the plain ones.
  s = s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/—/g, '--');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = ''; else if (c === '\\' && q === '"' && /["\\]/.test(s[i + 1] || '')) cur += s[++i]; else cur += c; }
    else if (c === '"' || c === "'") { q = c; has = true; }
    else if (c === '\\' && i + 1 < s.length) { cur += s[++i]; has = true; }
    else if (/\s/.test(c)) { if (has) out.push(cur); cur = ''; has = false; }
    else { cur += c; has = true; }
  }
  if (has) out.push(cur);
  return out;
}
