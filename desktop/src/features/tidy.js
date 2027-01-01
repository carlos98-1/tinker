// Tidy Up Code, as an ordinary edit: one undo puts it back, and the cursor stays where it was.
import { diff } from '@codemirror/merge';
import { isolateHistory } from '@codemirror/commands';

export default ctx => {
  const tidy = ctx.attempt(async () => {
    const k = ctx.active, d = ctx.cur(); if (!d || d.diff || d.clash) return ctx.say('Open a code file first.');
    const text = ctx.textOf(k), name = ctx.base(d.path), r = await ctx.call('tidy', ctx.ext(d.path), text);
    if (r.problem) return ctx.say({
      kind: 'Tinker can tidy Python, Java, JavaScript, HTML, CSS, JSON and Markdown.', big: `${name} is too big to tidy.`, java: 'Tinker needs Java on this Mac to tidy Java code.', old: 'Tidying Java code needs Java 17 or newer. This Mac is using an older one.', failed: `Tinker couldn’t tidy ${name}. Nothing was changed.`,
      broken: `There is a mistake${r.line ? ' near line ' + r.line : ''}. Fix it first, then Tinker can tidy the file.`,
    }[r.problem], r.problem !== 'kind');
    if (ctx.active !== k || ctx.textOf(k) !== text) return ctx.say('The file changed in the meantime, so it wasn’t tidied.');
    if (r.text === text) return ctx.say(`${name} is already tidy.`);
    const changes = diff(text, r.text, { scanLimit: 2000, timeout: 500 }).map(c => ({ from: c.fromA, to: c.toA, insert: r.text.slice(c.fromB, c.toB) }));
    ctx.editor.view.dispatch({ changes, annotations: isolateHistory.of('full'), userEvent: 'input.format', scrollIntoView: true });
    ctx.say(`Tidied ${name}. Undo puts it back.`);
  });
  return { commands: { tidy }, names: [['Tidy Up Code', 'tidy', '⇧⌥F']], needsFolder: ['tidy'] };
};
