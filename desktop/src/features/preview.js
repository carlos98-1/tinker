// A live preview beside Markdown files, and Save as PDF for Markdown, notebooks and code.
import { EditorView } from '@codemirror/view';
import { links, painter, pictures, written } from './markdown.js';

const isMd = p => /\.(md|markdown)$/i.test(p || '');
const PAPER = `@page{size:A4}*{box-sizing:border-box}body{font:11pt/1.5 -apple-system,"Helvetica Neue",Arial,sans-serif;color:#111;margin:0;overflow-wrap:anywhere}h1{font-size:20pt;line-height:1.25}h2{font-size:15pt}h3{font-size:12.5pt}h1,h2,h3,h4{break-after:avoid;margin:1.1em 0 .5em}body>:first-child,body>div>:first-child{margin-top:0}
a{color:#0645ad}img{max-width:100%;max-height:22cm}pre,code{font-family:Menlo,Consolas,monospace;font-size:9pt}pre{background:#f5f6f8;padding:8px 10px;border-radius:4px;white-space:pre-wrap}table{border-collapse:collapse;margin:8px 0;font-size:10pt}th,td{border:1px solid #bbb;padding:3px 8px;text-align:left}.fine th,.fine td{text-align:right}th{background:#eef0f3}tr,img,.n-sum{break-inside:avoid}blockquote{margin:0;padding-left:12px;border-left:3px solid #ccc;color:#555}.n-sum{text-align:center;margin:10px 0}.n-badsum{color:#b00}
.p-k{color:#0033b3}.p-s{color:#067d17}.p-u{color:#a3460c}.p-c{color:#747a80;font-style:italic}.p-f{color:#00627a}.p-y{color:#6f42a1}
.name{font-size:9pt;color:#555;border-bottom:1px solid #bbb;padding-bottom:4px;margin-bottom:10px}.l{display:flex;font:8.5pt/1.45 Menlo,Consolas,monospace}.l i{flex:0 0 3.4em;color:#9299a1;font-style:normal;text-align:right;padding-right:1.2em}.l span.w{flex:1;min-width:0;white-space:pre-wrap;tab-size:4}
.cell{margin:10px 0}.cell pre.in{border:1px solid #d5d8dd;margin:0}.cell pre.out{background:none;margin:4px 0 0;padding:0 10px}.cell .bad{color:#b00}.cell .fine{padding:4px 10px 0}`;
export const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${title.replace(/[&<>]/g, c => `&#${c.charCodeAt(0)};`)}</title><style>${PAPER}</style></head><body>${body}</body></html>`;

export default ctx => {
  const { el, call, say, attempt, pref, $ } = ctx, paint = painter(ctx); let soon = 0, view = null, shown = null;
  const body = el('div', { className: 'n-read' }), side = el('section', { id: 'preview', tabIndex: 0, aria: { label: 'Preview' } }, body);
  const button = el('button', { id: 'preview-button', className: 'small', textContent: 'Preview', title: 'Show this file the way it will look (Shift+Cmd+V)', hidden: true, onclick: () => toggle() }); $('debug').before(button);
  links(ctx, side, () => here());
  const on = () => pref('preview') !== false, here = () => { const d = ctx.cur(); return d && !d.diff && isMd(d.path) ? d.path : null; };
  const draw = attempt(async () => {
    const path = here(); if (!path || !side.isConnected) return; const same = shown === path, top = side.scrollTop; shown = path;
    const n = written(ctx.textOf(path), { load: pictures(ctx, path), paint }); if (same) await Promise.race([n.ready, new Promise(r => setTimeout(r, 150))]); if (here() !== path) return;
    body.replaceChildren(...n.childNodes); if (!body.childNodes.length) body.append(el('p', { className: 'n-empty', textContent: 'Nothing written yet.' })); side.scrollTop = same ? top : 0;
  });
  function place() {
    const path = here(), want = path && on() && !$('halves').querySelector('.half-name:not([hidden])'); button.hidden = !path; button.setAttribute('aria-pressed', String(!!want)); button.textContent = want ? 'Hide preview' : 'Preview';
    if (!want) { side.remove(); shown = null; return; } if (!side.isConnected || side !== $('halves').lastChild) $('halves').append(side); if (shown !== path) draw();
  }
  function toggle() { if (!here()) return say('Open a Markdown file (.md) to preview it.'); if ($('halves').querySelector('.half-name:not([hidden])')) { say('Close one of the two files first.'); return; } pref('preview', !on()); place(); ctx.editor.view.focus(); }
  const follow = v => { const s = v.scrollDOM, most = s.scrollHeight - s.clientHeight; if (side.isConnected && v === ctx.editor.view && most > 0) side.scrollTop = s.scrollTop / most * (side.scrollHeight - side.clientHeight); };

  const pdf = attempt(async () => {
    const d = ctx.cur(); if (!d) return say('Open a file first.'); let html;
    if (d.saver?.print) html = await d.saver.print();
    else if (d.diff) return say('Open the file itself to save it as a PDF.');
    else if (isMd(d.path)) { const n = written(ctx.textOf(d.path), { load: pictures(ctx, d.path), paint }); await n.ready; html = n.innerHTML; }
    else { const box = el('div'); let n = 0; box.append(el('div', { className: 'name', textContent: d.path }), paint(ctx.textOf(d.path).replace(/\n$/, ''), ctx.ext(d.path), to => { const w = el('span', { className: 'w' }); to.append(el('div', { className: 'l' }, el('i', { textContent: ++n }), w)); return w; })); html = box.innerHTML; }
    const name = ctx.base(d.path); say('Making the PDF…'); const saved = await call('pdfSave', page(name, html), name.replace(/\.(md|markdown|ipynb)$/i, '')); say(saved ? `Saved ${saved}.` : '');
  });
  return {
    extensions: path => isMd(path) ? [EditorView.updateListener.of(u => { if (u.docChanged) { clearTimeout(soon); soon = setTimeout(draw, 150); } }), EditorView.domEventHandlers({ scroll: (e, v) => { follow(v); } })] : [],
    commands: { preview: toggle, pdf }, names: [['Show or Hide Preview', 'preview', '⇧⌘V'], ['Save as PDF…', 'pdf']], needsFolder: ['preview', 'pdf'],
    on: { show: place, folder: place, beside: place, saved: () => { if (side.isConnected) draw(); } },
  };
};
