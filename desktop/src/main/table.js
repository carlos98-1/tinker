// Reads, sorts, filters and sums up one table. The whole file stays in one string and each cell is just a pair
// of offsets into it, so a file with millions of cells fits in memory. Runs in its own thread, see table-worker.js.
import { isUtf8 } from 'node:buffer';

const LOW = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';      // bytes 80 to 9f in Windows-1252
const MOST = 6e7;                       // cells
export function decode(b) {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return [b.toString('utf8', 3), 'UTF-8 with BOM'];
  let zero = [0, 0]; const look = Math.min(b.length, 4000);
  for (let i = 0; i < look; i++) if (!b[i]) zero[i & 1]++;
  const le = b[0] === 0xff && b[1] === 0xfe, be = b[0] === 0xfe && b[1] === 0xff;
  if (le || !be && zero[1] > look * .2 && !zero[0]) return [b.toString('utf16le', le ? 2 : 0), 'UTF-16'];
  if (be || zero[0] > look * .2 && !zero[1]) return [Buffer.from(b.subarray(be ? 2 : 0, b.length & ~1)).swap16().toString('utf16le'), 'UTF-16'];
  if (b.includes(0)) throw new Error('This is not a table. It has data in it that is not text.');
  if (isUtf8(b)) return [b.toString('utf8'), 'UTF-8'];
  return [b.toString('latin1').replace(/[\x80-\x9f]/g, c => LOW[c.charCodeAt(0) - 128]), 'Windows-1252'];
}

const Q = 34, CR = 13, LF = 10;
// Calls cell(start, end, quoted) and row() as it goes. A quote only counts at the start of a cell.
export function scan(s, at, delim, cell, row, limit = Infinity) {
  const D = delim.charCodeAt(0), n = s.length; let i = at, tries = 0, rows = 0;
  while (i < n && rows < limit) {
    let c = s.charCodeAt(i);
    if (c === LF || c === CR) { i += c === CR && s.charCodeAt(i + 1) === LF ? 2 : 1; continue; }      // empty line
    for (;;) {
      const from = i; let quoted = 0; c = s.charCodeAt(i);
      if (c === Q && tries < 20) {
        let j = i + 1;
        for (;;) { j = s.indexOf('"', j); if (j < 0 || s.charCodeAt(j + 1) !== Q) break; j += 2; }
        if (j < 0) tries++;             // never closed, so it is an ordinary character
        else { quoted = 1; i = j + 1; }
      }
      while (i < n && (c = s.charCodeAt(i)) !== D && c !== LF && c !== CR) i++;
      cell(from, i, quoted);
      if (i < n && c === D) { i++; if (i < n) continue; cell(n, n, 0); }
      break;
    }
    row(); rows++;
    if (i < n) i += s.charCodeAt(i) === CR && s.charCodeAt(i + 1) === LF ? 2 : 1;
  }
}
export function findDelimiter(s, tsv) {
  let best = tsv ? '\t' : ',', top = 0;
  const head = s.slice(0, 200000);
  for (const d of tsv ? ['\t', ',', ';', '|'] : [',', ';', '\t', '|']) {
    const counts = []; let n = 0;
    scan(head, 0, d, () => n++, () => { counts.push(n); n = 0; }, 100);
    if (head.length < s.length && counts.length > 1) counts.pop();
    if (!(counts[0] > 1)) continue;
    const same = counts.filter(c => c === counts[0]).length / counts.length, points = same + Math.min(counts[0], 50) / 1000;
    if (points > top) { top = points; best = d; }
  }
  return best;
}

const MISSING = new Set(['', 'NA', 'N/A', '#N/A', 'NaN', 'nan', 'null', 'NULL', 'None', '<NA>']);      // as pandas reads them
export const missing = v => MISSING.has(v.trim());
export function number(v, comma) {
  v = v.trim(); const c = v.charCodeAt(0);
  if (!(c >= 48 && c <= 57 || c === 45 || c === 43 || c === 46 || c === 163 || c === 36 || c === 8364)) return NaN;
  if (comma && /^[-+]?\d+,\d+$/.test(v)) return +v.replace(',', '.');
  if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(v)) return /^[-+]?0\d/.test(v) ? NaN : +v;      // 00123 is an ID, not a number
  const m = v.match(/^([-+]?)[£$€]?([-+]?)(\d+|\d{1,3}(?:,\d{3})+)?(\.\d+)?%?$/);
  return m && (m[3] || m[4]) ? +((m[1] || m[2]) + (m[3] || '').replace(/,/g, '') + (m[4] || '')) : NaN;
}
// Reads 2024-03-01, 2024/03/01 and 01/03/2024 (day first unless `us`), with an optional time.
export function date(v, us) {
  const m = v.trim().match(/^(?:(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}))(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?(?: ?(?:Z|UTC|[-+]\d{2}:?\d{2}))?)?$/);
  if (!m) return NaN;
  const [y, mo, d] = m[1] ? [m[1], m[2], m[3]] : us ? [m[6], m[4], m[5]] : [m[6], m[5], m[4]];
  return +mo < 1 || +mo > 12 || +d < 1 || +d > 31 ? NaN : Date.UTC(y, mo - 1, d, m[7] || 0, m[8] || 0, Math.floor(m[9] || 0));
}
const truth = v => /^(true|false|yes|no)$/i.test(v.trim());

export class Table {
  constructor(bytes, { tsv, header } = {}) {
    [this.text, this.encoding] = decode(bytes);
    const s = this.text; let at = 0;
    const sep = s.match(/^sep=(.)\r?\n/i);                                                         // Excel's own hint
    if (sep) { at = sep[0].length; this.delim = sep[1]; } else this.delim = findDelimiter(s, tsv);
    this.comma = this.delim === ';';
    let start = new Uint32Array(1 << 16), end = new Uint32Array(1 << 16), rows = new Uint32Array(1 << 14), n = 0, r = 0, first = 0;
    const more = (a, size) => { const b = new Uint32Array(size); b.set(a); return b; };
    this.width = 0; const widths = new Map();
    scan(s, at, this.delim, (a, b, q) => {
      if (n === start.length) { if (n >= MOST) throw new Error('This table has too many cells to show here.'); const size = Math.min(MOST, n * 2); start = more(start, size); end = more(end, size); }
      start[n] = a * 2 + q; end[n++] = b;       // files are far smaller than 2^31 characters, so the spare bit marks quotes
    }, () => {
      if (r + 1 >= rows.length) rows = more(rows, rows.length * 2);
      const w = n - first; if (w > this.width) this.width = w;
      if (!widths.has(w) || widths.size < 1000) widths.set(w, (widths.get(w) || 0) + 1);
      rows[r++] = first; first = n; rows[r] = n;
    });
    Object.assign(this, { start, end, rows, lines: r });
    const usual = [...widths].sort((a, b) => b[1] - a[1])[0];
    this.usual = usual?.[0] || 0; this.uneven = r - (usual?.[1] || 0);
    this.sortedBy = ''; this.cache = new Map();
    this.header = header ?? this.guessHeader(); this.setView({});
  }
  get count() { return this.lines - (this.header ? 1 : 0); }
  // `r` counts every line of the table, including the one with the names. Cells a short row doesn't have are undefined.
  cell(r, c) {
    const i = this.rows[r] + c; if (i >= this.rows[r + 1]) return undefined;
    const a = this.start[i], from = a >>> 1, to = this.end[i];
    if (!(a & 1)) return this.text.slice(from, to);
    const close = this.text.lastIndexOf('"', to - 1), tail = this.text.slice(close + 1, to);
    return this.text.slice(from + 1, close).replaceAll('""', '"') + tail;
  }
  // A first line with numbers above columns of numbers is data, not names. Years are common as names, so they don't count.
  guessHeader() {
    if (this.lines < 2) return true;
    const isNumber = v => v !== undefined && !Number.isNaN(number(v, this.comma)); let clash = 0;
    for (let c = 0; c < this.width; c++) {
      const v = this.cell(0, c); if (!isNumber(v) || /^\s*(1[89]|20)\d\d\s*$/.test(v)) continue;
      if ([1, 2, 3].some(r => r < this.lines && isNumber(this.cell(r, c)))) clash++;
    }
    return !clash;
  }
  names() { return Array.from({ length: this.width }, (_, c) => (this.header && this.lines && this.cell(0, c)?.trim()) || `Column ${c + 1}`); }
  *lineNumbers(only) { const h = this.header ? 1 : 0; if (only) yield* this.order; else for (let r = h; r < this.lines; r++) yield r; }
  // What most of a column holds, judged from up to 2,000 rows spread through the file.
  look(c) {
    const step = Math.max(1, Math.floor(this.count / 2000)); let n = 0, nums = 0, dates = 0, usDates = 0, bools = 0, len = 0;
    for (let r = this.header ? 1 : 0; r < this.lines; r += step) {
      const v = this.cell(r, c); if (v === undefined || missing(v)) continue;
      n++; len = Math.max(len, Math.min(60, v.length));
      if (!Number.isNaN(number(v, this.comma))) nums++; else if (truth(v)) bools++;
      else { const d = !Number.isNaN(date(v)), u = !Number.isNaN(date(v, true)); if (d) dates++; if (u) usDates++; }
    }
    return { type: !n ? 'empty' : nums === n ? 'number' : bools === n ? 'boolean' : dates === n || usDates === n ? 'date' : 'text', us: dates < usDates, len };
  }
  columns() { return this.cols ??= this.names().map((name, c) => ({ name, ...this.look(c) })); }
  key(c) { const col = this.columns()[c]; return col.type === 'date' ? v => date(v, col.us) : v => number(v, this.comma); }

  // Puts the rows in order (`sort` is [column, 1 or -1]) and leaves out those without `filter` in any cell.
  setView({ sort = null, filter = '', header } = {}) {
    if (header !== undefined && header !== this.header) { this.header = header; this.cols = null; this.sortedBy = ''; this.cache.clear(); }
    if (sort && !(sort[0] < this.width)) sort = null;
    const by = JSON.stringify(sort);
    if (by !== this.sortedBy || !this.all) { this.all = sort ? this.sorted(...sort) : null; this.sortedBy = by; }
    const n = this.count, h = this.header ? 1 : 0, keep = filter ? this.matching(filter) : null;
    const from = this.all || { length: n, at: 0 };
    if (!keep) this.order = this.all || Uint32Array.from({ length: n }, (_, i) => i + h);
    else {
      const out = new Uint32Array(keep.total); let k = 0;
      if (this.all) { for (const r of from) if (keep.has[r]) out[k++] = r; } else for (let r = h; r < this.lines; r++) if (keep.has[r]) out[k++] = r;
      this.order = out;
    }
    this.sort = sort; this.filter = filter; this.cache.clear();
  }
  matching(q) {
    const has = new Uint8Array(this.lines), h = this.header ? 1 : 0; let total = 0;
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
    const inRow = r => { for (let c = 0; c < this.width; c++) { const v = this.cell(r, c); if (v === undefined) return false; re.lastIndex = 0; if (re.test(v)) return true; } return false; };
    if (q.includes('"')) { for (let r = h; r < this.lines; r++) if (inRow(r)) { has[r] = 1; total++; } return { has, total }; }
    // Looks through the whole text at once, then checks that each match is really inside one cell.
    if (h >= this.lines) return { has, total };
    let r = h; const begins = i => this.start[this.rows[i]] >>> 1; let m, from = begins(h);
    for (;;) {
      re.lastIndex = from; m = re.exec(this.text); if (!m) break;
      let lo = r, hi = this.lines - 1; while (lo < hi) { const mid = lo + hi + 1 >> 1; begins(mid) <= m.index ? lo = mid : hi = mid - 1; }
      r = lo; if (inRow(r)) { has[r] = 1; total++; }
      if (++r >= this.lines) break; from = begins(r);
    }
    return { has, total };
  }
  // Numbers (or dates) in order, then text, then missing values, which stay last both ways. Equal rows keep their order.
  sorted(c, dir) {
    const n = this.count, h = this.header ? 1 : 0, key = this.key(c), rank = new Float64Array(n), kind = new Uint8Array(n), texts = new Map();
    for (let i = 0; i < n; i++) {
      const v = this.cell(i + h, c);
      if (v === undefined || missing(v)) { kind[i] = 2; continue; }
      const k = key(v); if (!Number.isNaN(k)) { rank[i] = k; continue; }
      kind[i] = 1; let id = texts.get(v); if (id === undefined) texts.set(v, id = texts.size); rank[i] = id;
    }
    if (texts.size) {
      const order = new Intl.Collator('en-GB', { numeric: true, sensitivity: 'base' }), words = [...texts.keys()].sort(order.compare), place = new Float64Array(words.length);
      let p = 0; words.forEach((w, i) => { if (i && order.compare(words[i - 1], w)) p++; place[texts.get(w)] = p; });
      for (let i = 0; i < n; i++) if (kind[i] === 1) rank[i] = place[rank[i]];
    }
    const out = Uint32Array.from({ length: n }, (_, i) => i);
    out.sort((a, b) => (kind[a] === 2 || kind[b] === 2 ? kind[a] - kind[b] : dir * (kind[a] - kind[b] || rank[a] - rank[b])) || a - b);
    return out.map(i => i + h);
  }
  info() {
    return { columns: this.columns(), rows: this.count, shown: this.order.length, header: this.header, sort: this.sort, filter: this.filter,
      encoding: this.encoding, delimiter: this.delim, uneven: this.uneven, usual: this.usual };
  }
  // Each row is its number in the file followed by the cells asked for, cut short if they are very long.
  page(from, n, c0, c1) {
    const out = [], h = this.header ? 1 : 0;
    for (let i = Math.max(0, from); i < Math.min(from + n, this.order.length); i++) {
      const r = this.order[i], row = [r - h + 1];
      for (let c = c0; c < Math.min(c1, this.width); c++) { const v = this.cell(r, c) ?? ''; row.push(v.length > 300 ? v.slice(0, 300) + '…' : v); }
      out.push(row);
    }
    return out;
  }
  copy(r0, r1, c0, c1, names) {
    r1 = Math.min(r1, this.order.length - 1); c1 = Math.min(c1, this.width - 1);
    const wrap = v => /[\t\n\r"]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v, out = []; let size = 0;
    if (names) out.push(this.names().slice(c0, c1 + 1).map(wrap).join('\t'));
    for (let i = r0; i <= r1; i++) {
      const row = []; for (let c = c0; c <= c1; c++) row.push(wrap(this.cell(this.order[i], c) ?? ''));
      const l = r0 === r1 && c0 === c1 && !names ? this.cell(this.order[i], c0) ?? '' : row.join('\t');      // one cell is copied exactly as it is
      size += l.length; if (size > 1e8) throw new Error('That is too much to copy at once. Select fewer cells.');
      out.push(l);
    }
    return out.join('\n');
  }
  // Sums up one column over the rows that are showing.
  summary(c) {
    if (!(c < this.width)) return null;
    if (this.cache.has(c)) return this.cache.get(c);
    const key = number, order = this.order, n = order.length, nums = new Float64Array(n), seen = new Map(), us = this.columns()[c].us;
    let k = 0, gone = 0, bools = 0, dates = 0, first = Infinity, last = -Infinity, firstText = '', lastText = '', whole = true, odd = '';
    for (let i = 0; i < n; i++) {
      const v = this.cell(order[i], c);
      if (v === undefined || missing(v)) { gone++; continue; }
      const t = v.trim(); seen.set(t, (seen.get(t) || 0) + 1);
      const x = key(t, this.comma);
      if (!Number.isNaN(x)) { nums[k++] = x; if (whole && !Number.isInteger(x)) whole = false; continue; }
      if (!odd) odd = t.slice(0, 60);
      if (truth(t)) { bools++; continue; }
      const d = date(t, us); if (!Number.isNaN(d)) { dates++; if (d < first) { first = d; firstText = t; } if (d > last) { last = d; lastText = t; } }
    }
    const has = n - gone, type = !has ? 'empty' : k === has ? 'number' : bools === has ? 'boolean' : dates === has ? 'date' : 'text';
    const out = { name: this.columns()[c].name, type, rows: n, all: this.count, count: has, missing: gone, distinct: seen.size };
    if (type === 'number') {
      const a = nums.subarray(0, k).sort(); let sum = 0, mean = 0, sq = 0;
      for (let i = 0; i < k; i++) { sum += a[i]; const d = a[i] - mean; mean += d / (i + 1); sq += d * (a[i] - mean); }
      Object.assign(out, { whole, min: a[0], max: a[k - 1], sum, mean, median: k % 2 ? a[k >> 1] : (a[(k >> 1) - 1] + a[k >> 1]) / 2, sd: k > 1 ? Math.sqrt(sq / (k - 1)) : null, bins: bins(a, whole) });
    } else {
      out.top = [...seen].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([v, n]) => [v.slice(0, 200), n]);
      if (type === 'date') Object.assign(out, { first: firstText, last: lastText });
      else if (type === 'text' && k) Object.assign(out, { numbers: k, odd });
    }
    this.cache.set(c, out); return out;
  }
}
// Groups for a small chart, on round edges: 0 to 10, 10 to 20...
function bins(a, whole) {
  const lo = a[0], hi = a[a.length - 1]; if (!(hi > lo) || !Number.isFinite(hi - lo)) return null;
  const raw = (hi - lo) / Math.min(14, Math.max(5, Math.ceil(Math.sqrt(a.length)))), p = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 2.5, 5, 10].find(x => x * p >= raw * .999) * p; if (whole) step = Math.max(1, step === 2.5 ? 2 : step);
  const single = whole && step === 1, from = Math.floor(lo / step) * step, n = Math.max(1, single ? hi - from + 1 : Math.ceil((hi - from) / step - 1e-9)), counts = new Array(n).fill(0);
  for (const x of a) counts[Math.min(n - 1, Math.max(0, Math.floor((x - from) / step + 1e-9)))]++;
  return { from, step, counts, single };
}
