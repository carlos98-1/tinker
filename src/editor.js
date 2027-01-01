import { basicSetup } from 'codemirror';
import { EditorState, Compartment, Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { indentWithTab, insertTab, indentLess, undo, redo } from '@codemirror/commands';
import { HighlightStyle, syntaxHighlighting, indentUnit } from '@codemirror/language';
import { openSearchPanel } from '@codemirror/search';
import { python } from '@codemirror/lang-python';
import { java } from '@codemirror/lang-java';
import { snippetCompletion, completeAnyWord, closeCompletion, completionStatus } from '@codemirror/autocomplete';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { xml } from '@codemirror/lang-xml';
import { sql } from '@codemirror/lang-sql';
import { tags as t } from '@lezer/highlight';

export const ext = p => (p.match(/\.([^./]+)$/) || [, ''])[1].toLowerCase();
// Java has no built-in suggestions, so offer words from the file plus a few shortcuts.
const shortcuts = [
  ['sout', 'System.out.println(${});', 'print a line'], ['fori', 'for (int ${i} = 0; ${i} < ${n}; ${i}++) {\n\t${}\n}', 'counting loop'],
  ['main', 'public static void main(String[] args) {\n\t${}\n}', 'main method'], ['scanner', 'Scanner ${in} = new Scanner(System.in);', 'read input'],
].map(([label, t, detail]) => snippetCompletion(t, { label, detail, type: 'snippet', boost: 9 }));
const javaWords = 'String System Integer Double Boolean Character Math Scanner ArrayList List Map HashMap Set HashSet Arrays Collections Random StringBuilder Object Exception RuntimeException IllegalArgumentException Override public private protected static final class interface extends implements abstract return void boolean double float long char byte short switch case default break continue while else throw throws catch finally instanceof import package super this null true false enum record'
  .split(' ').map(label => ({ label, type: /^[A-Z]/.test(label) ? 'class' : 'keyword' }));
const javaLanguage = () => {
  const j = java();
  const known = c => { const w = c.matchBefore(/[A-Za-z_]\w*/); return w && w.text[0] !== '.' ? { from: w.from, options: [...shortcuts, ...javaWords], validFor: /^\w*$/ } : null; };
  return [j, j.language.data.of({ autocomplete: known }), j.language.data.of({ autocomplete: completeAnyWord })];
};
const languages = {
  java: javaLanguage, py: python, js: javascript, mjs: javascript, jsx: () => javascript({ jsx: true }), ts: () => javascript({ typescript: true }),
  tsx: () => javascript({ jsx: true, typescript: true }), html, htm: html, css, json, md: markdown, sql, xml, svg: xml,
};
const colours = syntaxHighlighting(HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.bool, t.null, t.self], color: 'var(--kw)' },
  { tag: [t.string, t.attributeValue, t.special(t.string), t.regexp], color: 'var(--str)', fontWeight: 'var(--strw, inherit)' },
  { tag: [t.number, t.atom, t.escape], color: 'var(--num)' },
  { tag: [t.comment, t.meta], color: 'var(--com)', fontStyle: 'var(--comst, italic)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName)), t.tagName, t.link], color: 'var(--fn)' },
  { tag: [t.className, t.typeName, t.standard(t.variableName)], color: 'var(--ty)' },
  { tag: t.attributeName, color: 'var(--attr, var(--ty))' },
  { tag: t.heading, fontWeight: 'bold', color: 'var(--fn)' },
  { tag: t.strong, fontWeight: 'bold' }, { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.invalid, color: 'var(--err)' },
]));
const look = EditorView.theme({
  '&': { backgroundColor: 'var(--bg)', color: 'var(--ink)' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.55' },
  '.cm-content': { caretColor: 'var(--go)', padding: '10px 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--go)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { background: 'var(--sel)' },
  '.cm-gutters': { backgroundColor: 'var(--bg)', color: 'var(--dim)', border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--sel) 28%, transparent)' },
  '.cm-activeLineGutter': { color: 'var(--ink)' },
  '.cm-selectionMatch, .cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--go) 28%, transparent)' },
  '.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--go) 60%, transparent)' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'transparent', outline: '1px solid var(--dim)' },
  '.cm-foldPlaceholder': { background: 'var(--panel)', border: 'none', color: 'var(--dim)' },
  '.cm-panels': { backgroundColor: 'var(--panel)', color: 'var(--ink)' },
  '.cm-panels-top': { borderBottom: '1px solid var(--line)' },
  '.cm-panel.cm-search': { padding: '6px 28px 6px 10px' },
  '.cm-textfield': { background: 'var(--sunk)', border: '1px solid var(--line)', borderRadius: '5px', fontSize: 'max(13px, var(--field, 13px))' },
  '.cm-button': { background: 'transparent', backgroundImage: 'none', border: '1px solid var(--line)', borderRadius: '5px' },
  '.cm-tooltip': { backgroundColor: 'var(--panel)', border: '1px solid var(--line)', borderRadius: '6px', overflow: 'hidden' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '3px 8px' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': { background: 'var(--sel)', color: 'var(--ink)' },
});

export function createEditor(parent, { onChange, onRun, onSave, extra = () => [] }) {
  const view = new EditorView({ parent });
  const wrap = new Compartment();
  return {
    view,
    state: (path, text, more = []) => EditorState.create({
      doc: text,
      extensions: [
        Prec.highest(keymap.of([
          { key: 'Mod-Enter', run: () => (onRun(), true) },
          { key: 'Mod-s', run: () => (onSave(), true), preventDefault: true },
        ])),
        extra(path), more, basicSetup, keymap.of([indentWithTab]),
        indentUnit.of(['py', 'java'].includes(ext(path)) ? '    ' : '  '), EditorState.tabSize.of(4),
        languages[ext(path)]?.() || [], look, colours,
        wrap.of(['md', 'txt', ''].includes(ext(path)) ? EditorView.lineWrapping : []),
        EditorView.contentAttributes.of({ autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Code: ' + path }),
        // Suggestions still on their way when you leave the editor would open late and stay over the text.
        EditorView.domEventHandlers({ blur: (e, v) => { if (completionStatus(v.state) === 'pending') setTimeout(() => { if (!v.hasFocus) closeCompletion(v); }); } }),
        EditorView.updateListener.of(u => { if (u.docChanged) onChange(u.state.doc.toString()); }),
      ],
    }),
    goTo(line) {
      const l = view.state.doc.line(Math.min(Math.max(line, 1), view.state.doc.lines));
      view.dispatch({ selection: { anchor: l.from + l.text.match(/^\s*/)[0].length }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) });
      view.focus();
    },
    symbols: [
      ['Tab', '⇥', () => insertTab(view)], ['Un-indent', '⇤', () => indentLess(view)],
      ['Undo', '↶', () => undo(view)], ['Redo', '↷', () => redo(view)], ['Find', '⌕', () => openSearchPanel(view)],
      ...['()', '[]', '{}', '""', "''"].map(p => [p, p, () => {
        const r = view.state.changeByRange(r => ({
          changes: [{ from: r.from, insert: p[0] }, { from: r.to, insert: p[1] }],
          range: r.empty ? r.constructor.cursor(r.from + 1) : r.constructor.range(r.from + 1, r.to + 1),
        }));
        view.dispatch(r);
      }]),
      ...[':', '=', '_', '#', '.', ',', '<', '>', '+', '-', '*', '/', '%', '\\', '|', '&', '!', ';'].map(c => [c, c, () => view.dispatch(view.state.replaceSelection(c))]),
    ],
  };
}
