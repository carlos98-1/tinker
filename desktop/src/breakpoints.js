// Red dots in the gutter for the Python debugger, and the highlight on the line it stopped at.
import { StateField, StateEffect, RangeSet } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, gutter } from '@codemirror/view';

export const setStopped = StateEffect.define();
const toggle = StateEffect.define();
const dot = new class extends GutterMarker { elementClass = 'on'; }();

const points = StateField.define({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) if (e.is(toggle)) {
      let has = false;
      set.between(e.value, e.value, () => { has = true; });
      set = has ? set.update({ filter: from => from !== e.value }) : set.update({ add: [dot.range(e.value)] });
    }
    return set;
  },
});
const stopped = StateField.define({
  create: () => Decoration.none,
  update(d, tr) {
    d = d.map(tr.changes);
    for (const e of tr.effects) if (e.is(setStopped)) d = e.value ? Decoration.set([Decoration.line({ class: 'cm-stopped' }).range(tr.state.doc.line(Math.min(e.value, tr.state.doc.lines)).from)]) : Decoration.none;
    return d;
  },
  provide: f => EditorView.decorations.from(f),
});
export const toggleBreakpoint = (view, pos = view.state.doc.lineAt(view.state.selection.main.head).from) => view.dispatch({ effects: toggle.of(pos) });
export const breakpoints = [points, stopped, gutter({
  class: 'cm-bp', renderEmptyElements: true, markers: v => v.state.field(points),
  domEventHandlers: { mousedown(view, line) { toggleBreakpoint(view, line.from); return true; } },
})];
export function linesOf(state) {
  const f = state.field(points, false), out = new Set();
  f?.between(0, state.doc.length, from => { out.add(state.doc.lineAt(from).number); });
  return [...out];
}
