// Marks how deeply each line is indented. The retro look draws dotted guides and the fold line from this.
import { RangeSetBuilder, StateField } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, gutterLineClass } from '@codemirror/view';

const inside = new class extends GutterMarker { elementClass = 'cm-inside'; }();
const styles = new Map();
const guide = n => styles.get(n) || styles.set(n, Decoration.line({ attributes: { class: 'cm-guides', style: `--ind:${n}` } })).get(n);
function measure(state) {
  const lines = new RangeSetBuilder(), marks = new RangeSetBuilder(), doc = state.doc;
  if (doc.lines > 20000) return { lines: lines.finish(), marks: marks.finish() };
  const starts = [], depth = []; let pos = 0;
  for (const text of doc.iterLines()) {
    starts.push(pos); pos += text.length + 1;
    const m = text.match(/^[ \t]*/)[0];
    depth.push(m.length === text.length ? -1 : [...m].reduce((w, c) => c === '\t' ? w + 4 - w % 4 : w + 1, 0));
  }
  for (let i = depth.length - 1, next = 0; i >= 0; i--) if (depth[i] < 0) depth[i] = next; else next = depth[i];   // blank lines follow the next one
  depth.forEach((d, i) => { const n = Math.min(20, Math.ceil(d / 4)); if (n) { lines.add(starts[i], starts[i], guide(n)); marks.add(starts[i], starts[i], inside); } });
  return { lines: lines.finish(), marks: marks.finish() };
}
export const indents = StateField.define({
  create: measure, update: (v, tr) => tr.docChanged ? measure(tr.state) : v,
  provide: f => [EditorView.decorations.from(f, v => v.lines), gutterLineClass.from(f, v => v.marks)],
});
