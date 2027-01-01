// Turns Markdown into something safe to show, with maths, and colours code for printing. Files come from anywhere, so only
// plain formatting gets through: no scripts, styles, forms, or pictures from the internet.
import { language } from '@codemirror/language';
import { highlightCode, tagHighlighter, tags as t } from '@lezer/highlight';
import katex from 'katex';
import { Marked } from 'marked';

const TAGS = new Set('P H1 H2 H3 H4 H5 H6 UL OL LI B STRONG I EM U S DEL CODE PRE KBD BLOCKQUOTE TABLE THEAD TBODY TFOOT TR TH TD CAPTION A IMG HR BR SPAN DIV SUB SUP DL DT DD CENTER FONT DETAILS SUMMARY'.split(' '));
export function safe(html, files = false) {
  const from = new DOMParser().parseFromString(html, 'text/html').body, to = document.createElement('div');
  (function copy(a, b) {
    for (const n of a.childNodes) {
      if (n.nodeType === 3) b.append(n.data); if (n.nodeType !== 1 || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|IFRAME|OBJECT|SVG|MATH|TITLE|HEAD)$/i.test(n.tagName)) continue;
      if (n.tagName === 'INPUT' && n.type === 'checkbox') { b.append(n.hasAttribute('checked') ? '☑' : '☐'); continue; }
      if (!TAGS.has(n.tagName)) { copy(n, b); continue; }
      const e = document.createElement(n.tagName), src = n.getAttribute('src') || '', href = n.getAttribute('href') || '';
      if (n.tagName === 'IMG') {
        e.alt = n.getAttribute('alt') || ''; const w = n.getAttribute('width'); if (/^\d{1,4}$/.test(w || '')) e.width = w;
        if (/^data:image\/(png|jpeg|gif|webp);base64,/.test(src)) e.src = src; else if (files && src && !/^([a-z][\w+.-]*:|\/|#)/i.test(src)) e.dataset.file = src; else { b.append(e.alt ? `[Picture: ${e.alt}]` : '[Picture]'); continue; }
      }
      if (n.tagName === 'A' && /^(https?:|mailto:)/i.test(href)) { e.href = href; e.target = '_blank'; e.title = href; }
      else if (n.tagName === 'A' && href && !/^([a-z][\w+.-]*:|[/\\]{1,2})/i.test(href.replace(/[\0-\x20]/g, ''))) { e.dataset.to = href; e.tabIndex = 0; e.setAttribute('role', 'link'); e.title = href; }      // another file in the project, or a heading: see `links`
      for (const k of ['colspan', 'rowspan']) if (/^\d{1,3}$/.test(n.getAttribute(k) || '')) e.setAttribute(k, n.getAttribute(k));
      const code = n.tagName === 'CODE' && n.className.match(/language-(\w+)/)?.[1]; if (code) e.dataset.code = code.toLowerCase(); if (/^T[HD]$/.test(n.tagName) && /^(left|right|center)$/.test(n.getAttribute('align') || '')) e.style.textAlign = n.getAttribute('align');
      copy(n, e); b.append(e);
    }
  })(from, to);
  return to;
}

/* ---------- maths: $x$, $$x$$, \(x\), \[x\] and \begin{align} ---------- */
let sums = [];
const sum = (tex, big) => '\uE000' + (sums.push([tex, big]) - 1) + '\uE001', marker = /\uE000(\d+)\uE001/;
const FORMS = [[/^\$\$([\s\S]+?)\$\$/, true], [/^\\\[([\s\S]+?)\\\]/, true], [/^(\\begin\{(equation|align|gather|alignat)\*?\}[\s\S]+?\\end\{\2\*?\})/, true], [/^\$(?!\s)((?:\\[\s\S]|[^$\\\n])+?)(?<!\s)\$(?!\d)/, false], [/^\\\(([\s\S]+?)\\\)/, false]];
const maths = { name: 'maths', level: 'inline', start: s => { const i = s.search(/\$|\\[[(]|\\begin\{/); return i < 0 ? undefined : i; }, tokenizer(s) { for (const [re, big] of FORMS) { const m = s.match(re); if (m) return { type: 'maths', raw: m[0], tex: m[1], big }; } }, renderer: k => sum(k.tex, k.big) };
const reader = new Marked({ gfm: true, extensions: [maths] });
function drawSums(node) {
  const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), found = []; while (walk.nextNode()) if (marker.test(walk.currentNode.data)) found.push(walk.currentNode);
  for (const n of found) n.replaceWith(...n.data.split(/(\uE000\d+\uE001)/).map(p => {
    const m = p.match(marker); if (!m || !sums[m[1]]) return p; const [tex, big] = sums[m[1]], e = document.createElement(big ? 'div' : 'span'); if (big) e.className = 'n-sum';
    try { katex.render(tex, e, { output: 'mathml', displayMode: big, trust: false, maxExpand: 500 }); } catch { e.textContent = tex; e.className = 'n-badsum'; e.title = 'This formula has a mistake in it.'; } return e;
  }));
}
// `load(name)` fetches a picture that is a file in the project. `.ready` settles when they have all arrived.
export function written(text, { attached = {}, load, paint } = {}) {
  sums = []; const inline = (x, name) => { const p = attached[decodeURIComponent(name)], kind = p && Object.keys(p)[0]; return kind ? `](data:${kind};base64,${[].concat(p[kind]).join('').replace(/\s/g, '')})` : x; };
  const node = safe(reader.parse(text.replace(/[\uE000\uE001]/g, '').replace(/\]\(attachment:([^)\s]+)\)/g, inline)), !!load); drawSums(node); sums = [];
  if (paint) for (const c of node.querySelectorAll('pre > code[data-code]')) c.replaceChildren(paint(c.textContent, c.dataset.code));
  node.ready = Promise.all([...node.querySelectorAll('img[data-file]')].map(async i => { const url = await load(i.dataset.file).catch(() => null); if (url) { i.src = url; await i.decode().catch(() => {}); } else i.replaceWith(`[Picture: ${i.alt || i.dataset.file}]`); }));
  return node;
}

/* ---------- coloured code ---------- */
const LOOK = tagHighlighter([{ tag: [t.keyword, t.operatorKeyword, t.modifier, t.bool, t.null, t.self], class: 'k' }, { tag: [t.string, t.special(t.string), t.attributeValue, t.regexp], class: 's' }, { tag: [t.number, t.atom, t.escape], class: 'u' }, { tag: [t.comment, t.meta], class: 'c' }, { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName)), t.tagName], class: 'f' }, { tag: [t.className, t.typeName], class: 'y' }]);
const ALSO = { python: 'py', python3: 'py', javascript: 'js', typescript: 'ts', markdown: 'md', shell: 'sh', bash: 'sh' };
// `line`: called for each new line, for numbering.
export const painter = ctx => (code, ext, line) => {
  const out = document.createDocumentFragment(); let to = line ? line(out) : out; const lang = ctx.editor.state('pane:x.' + (ALSO[ext] || ext), '').facet(language);
  const put = (text, cls) => { if (cls) { const s = document.createElement('span'); s.className = 'p-' + cls.split(' ').pop(); s.textContent = text; to.append(s); } else to.append(text); }, next = () => { if (line) to = line(out); else to.append('\n'); };
  if (lang && code.length < 2e6) highlightCode(code, lang.parser.parse(code), LOOK, put, next); else code.split('\n').forEach((l, i) => { if (i) next(); put(l, ''); });
  return out;
};
// Where a picture named in `path` is, from the top of the project.
export const from = (path, name) => { const out = path.split('/').slice(0, -1); for (const p of decodeURIComponent(name.split(/[?#]/)[0]).split('/')) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); } return out.join('/'); };
export const pictures = (ctx, path) => async name => (await ctx.call('picture', from(path, name))).url;
// Makes links to other files in the project, and to headings, work inside `node`.
const slug = t => t.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
export const links = (ctx, node, path) => {
  const go = ctx.attempt(async to => {
    const [name, part] = to.split('#'), here = typeof path === 'function' ? path() : path; let p; try { p = name ? from(here, name) : here; } catch { p = name; }
    if (name && p !== here) { if (!await ctx.call('exists', p).catch(() => false)) return ctx.say(`There is no ${p} in this folder.`, true); return ctx.open(p); }
    if (part) { let want; try { want = decodeURIComponent(part); } catch { want = part; } const h = [...node.querySelectorAll('h1,h2,h3,h4,h5,h6')].find(h => slug(h.textContent) === slug(want)); if (h) h.scrollIntoView({ block: 'start' }); else ctx.say(`There is no heading called ${want} here.`, true); }
  });
  const at = e => e.target.closest?.('a[data-to]');
  node.addEventListener('click', e => { const a = at(e); if (a) { e.preventDefault(); e.stopPropagation(); go(a.dataset.to); } }); node.addEventListener('keydown', e => { const a = e.key === 'Enter' && at(e); if (a) { e.preventDefault(); e.stopPropagation(); go(a.dataset.to); } });
};
