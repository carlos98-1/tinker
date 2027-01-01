"""Runs a program once and writes down what every variable was at each line, so Tinker can play it back step by step.
Started as: python3 -m tinker_watch <name of this recording> file.py"""
import builtins
import json
import linecache
import os
import re
import sys
import traceback
import types

from tinker_debug import _PLAIN, _cut, _fields, _items, _lib, _name, _private, _show, _theirs

MOST_STEPS, MOST_BYTES, MOST_THINGS, MOST_FRAMES = 1000, 12_000_000, 350, 12
DULL = re.compile(r'\s*(def|class|import|from|async\s+def|@|"""|\'\'\'|global|nonlocal)\b|\s*(@|"""|\'\'\')')
steps, out, state = [], [], {'size': 0, 'chars': 0, 'on': True, 'more': False, 'wrote': False, 'depth': 0}
where = None
CHECK = os.environ.get('TINKER_VARS_CHECK')      # read once: when the program has run out of room, even looking this up fails


def _draw(v, left, seen, name, level=0):
    """A value as something the page can draw. Nothing here runs the student's own methods."""
    left[0] -= 1
    t = type(v)
    plain = {'s': _show(v, 1 if level else 0), 't': t.__name__}
    if t in _PLAIN or isinstance(v, (type, types.FunctionType, types.BuiltinFunctionType, types.MethodType, types.ModuleType, types.GeneratorType, BaseException)):
        return plain
    held, lib = _items(v), _lib(v)
    if lib == 'numpy' and t.__name__ == 'ndarray' and v.ndim in (1, 2) and 0 < v.size <= 400:
        rows = v.tolist()
        seen.setdefault('kept', []).append(rows)      # so no other value is given the same id
        held = len(rows), rows
    if not isinstance(v, dict) and not held and lib not in ('__main__',) and not _theirs(getattr(sys.modules.get(t.__module__), '__file__', None) or '<none>'):
        return plain
    if id(v) in seen:
        return {'same': seen[id(v)], 't': t.__name__}
    if level > 6 or left[0] <= 0:
        return plain
    seen[id(v)] = name
    if isinstance(v, dict):
        total, kind, pairs = dict.__len__(v), 'map', ((_show(k, 1), x) for k, x in dict.items(v))
    elif held:
        total, kind, pairs = held[0], 'set' if isinstance(v, (set, frozenset)) else 'list', ((str(i), x) for i, x in enumerate(held[1]))
    else:
        mine = _fields(v)
        if '_name_' in mine and '_value_' in mine:
            return plain
        total, kind, pairs = len(mine), 'obj', ((_private(k, v), x) for k, x in mine.items())
    kids = []
    for k, x in pairs:
        if len(kids) >= (60 if level < 2 else 20) or left[0] <= 0:
            break
        kids.append([k, _draw(x, left, seen, name + ('.' + k if kind == 'obj' else '[' + k + ']'), level + 1)])
    return {'k': kind, 't': t.__name__, 'n': total, 'of': kids}


def _vars(frame, left, seen):
    whole, rows = frame.f_code.co_name == '<module>', []
    names = frame.f_locals
    for k in sorted(list(names), key=lambda k: k not in ('self', 'cls')):
        if not isinstance(k, str) or k.startswith(('__', '.')) or whole and k.startswith('_'):
            continue
        v = names[k]
        if isinstance(v, types.ModuleType) or whole and isinstance(v, (type, types.FunctionType, types.BuiltinFunctionType)) or whole and _lib(v) in ('__future__', 'typing'):
            continue
        rows.append([k, _draw(v, left, seen, k)])
    return rows


def _ours(frame):
    code = frame.f_code
    return _theirs(code.co_filename) and (code.co_name == '<module>' or code.co_flags & 1 and not code.co_name.startswith('<'))


def _snap(frame, kind, line, text=''):
    stack, f = [], frame
    while f:
        if _ours(f):
            stack.append(f)
        f = f.f_back
    left, seen, frames = [MOST_THINGS], {}, []
    for f in stack[:MOST_FRAMES]:
        frames.append({'name': _name(f.f_code), 'line': f.f_lineno, 'vars': _vars(f, left, seen)})
    step = {'e': kind, 'file': os.path.realpath(frame.f_code.co_filename), 'line': line, 'depth': len(stack), 'frames': frames, 'out': state['chars']}
    if text:
        step['text'] = text
    size = len(json.dumps(step))
    if len(steps) >= MOST_STEPS or state['size'] + size > MOST_BYTES:
        state['more'] = True
        _stop()
        return
    state['size'] += size
    steps.append(step)


def _stop():
    state['on'] = False
    sys.settrace(None)
    f = sys._getframe()
    while f:
        f.f_trace = None
        f = f.f_back
    _write()          # the program may go on for a long time, or for ever


def _trace(frame, event, arg):
    if not state['on'] or not _ours(frame):
        return None
    try:
        if event == 'line':
            if not DULL.match(linecache.getline(frame.f_code.co_filename, frame.f_lineno)):
                _snap(frame, 'line', frame.f_lineno)
        elif event == 'return' and arg is not None and frame.f_code.co_name != '<module>' and not frame.f_code.co_flags & 0x20:
            _snap(frame, 'back', frame.f_lineno, _name(frame.f_code) + ' gives back ' + _cut(_show(arg), 120))
    except Exception:
        if CHECK:
            raise
    return _trace if state['on'] else None


def _write():
    if state['wrote'] or not where:
        return
    state['wrote'] = True
    try:
        with open(where + '.tmp', 'w', encoding='utf-8') as f:
            json.dump({'steps': steps, 'out': ''.join(out), 'more': state['more']}, f)
        os.replace(where + '.tmp', where)
    except OSError:
        pass


def _said(text):
    if state['on'] and state['chars'] < 200_000:
        out.append(text)
        state['chars'] += len(text)


def main():
    global where
    name, file = sys.argv[1:3]
    near = os.path.dirname(os.environ.get('TINKER_VARS', ''))
    where = os.path.join(near, 'watch-' + name) if near and os.path.isdir(near) else None
    sys.argv[:] = sys.argv[2:]
    sys.path[0] = os.path.dirname(os.path.realpath(file))
    write, ask, screen = sys.stdout.write, builtins.input, sys.stdout

    def heard(text):
        if sys.stdout is screen:
            _said(text)
        return write(text)

    def asked(prompt=''):
        was, state['on'] = state['on'], False       # asking is Python's business, so its output isn't counted twice
        try:
            answer = ask(prompt)
        finally:
            state['on'] = was
        _said(str(prompt) + answer + '\n')
        return answer
    sys.stdout.write = heard
    builtins.input = asked
    with open(file, 'rb') as f:
        code = f.read()
    main = types.ModuleType('__main__')
    main.__file__, main.__builtins__ = file, builtins
    sys.modules['__main__'] = main
    try:
        code = compile(code, file, 'exec')
        sys.settrace(_trace)
        try:
            exec(code, main.__dict__)
        finally:
            sys.settrace(None)
    except SystemExit:
        raise
    except BaseException as e:
        tb = e.__traceback__
        while tb and not _theirs(tb.tb_frame.f_code.co_filename):
            tb = tb.tb_next
        last, t, mine = None, tb, False
        while t:
            if _theirs(t.tb_frame.f_code.co_filename):
                last, mine = t, False
            mine = mine or t.tb_frame.f_code.co_filename == __file__
            t = t.tb_next
        if last and mine:
            last.tb_next = None       # it ran out of room while Tinker was looking, which is not the student's concern
        if last and state['on'] and not isinstance(e, KeyboardInterrupt):
            said = _cut(', '.join(a if isinstance(a, str) else _show(a) for a in e.args), 300)
            _snap(last.tb_frame, 'error', last.tb_lineno, type(e).__name__ + (': ' + said if said else ''))
        sys.stdout.flush()
        traceback.print_exception(type(e), e, tb)
        _write()
        sys.exit(130 if isinstance(e, KeyboardInterrupt) else 1)
    finally:
        _write()


if __name__ == '__main__':
    import tinker_watch      # the student's program takes the name __main__
    tinker_watch.main()
