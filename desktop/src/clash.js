// Reads the marks Git leaves in a file when two people changed the same lines. Used by both halves of the app.
const START = /^<{7}(?: .*)?$/, BASE = /^\|{7}(?: .*)?$/, MID = /^={7}$/, END = /^>{7}(?: .*)?$/;
const plain = t => t.replace(/\r\n?/g, '\n');
// Each clash is { from, to, ours, theirs }. `to` is the end of the closing mark, before its line break.
// `whole` ({ ours, theirs }), the two complete versions, settles which "=======" divides them when a file has such lines of its own.
export function clashes(text, whole) {
  if (!/^<{7}/m.test(text)) return [];
  const lines = []; let at = 0; for (const l of text.split('\n')) { lines.push({ from: at, text: l.endsWith('\r') ? l.slice(0, -1) : l }); at += l.length + 1; }
  const out = [], join = (a, b) => text.slice(lines[a].from, lines[b].from), ours = whole && plain(whole.ours), theirs = whole && plain(whole.theirs);
  for (let i = 0; i < lines.length; i++) {
    if (!START.test(lines[i].text)) continue;
    let end = i + 1, base = 0; const mids = [];
    for (; end < lines.length && !END.test(lines[end].text) && !START.test(lines[end].text); end++) { if (MID.test(lines[end].text)) mids.push(end); else if (!base && !mids.length && BASE.test(lines[end].text)) base = end; }
    if (end >= lines.length || !END.test(lines[end].text) || !mids.length) continue;
    const mid = whole && mids.length > 1 && mids.find(m => ours.includes(plain(join(i + 1, base || m))) && theirs.includes(plain(join(m + 1, end)))) || mids[0];
    out.push({ from: lines[i].from, to: lines[end].from + lines[end].text.length, ours: join(i + 1, base || mid), theirs: join(mid + 1, end) });
    i = end;
  }
  return out;
}
// The first line with a mark that is not part of a whole clash, or 0. Happens when someone edits the marks by hand.
export function stray(text) {
  const found = clashes(text); let at = 0, n = 0;
  for (const l of text.split('\n')) { n++; const t = l.replace(/\r$/, ''); if (/^(<{7}|>{7}|\|{7})( .*)?$/.test(t) && !found.some(c => at >= c.from && at <= c.to)) return n; at += l.length + 1; }
  return 0;
}
