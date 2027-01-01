"""Python's own debugger, plus two things for Tinker: each time it stops it writes down the variables for the panel, and it
stays out of code that isn't the student's. Started as: python3 -m tinker_debug [-c command]... file.py"""
import collections
import json
import os
import pdb
import sys
import sysconfig
import time
import types

_HERE = os.path.dirname(os.path.abspath(__file__))
_LIBS = tuple({os.path.realpath(p) + os.sep for p in [_HERE, *(sysconfig.get_path(n) or '' for n in ('stdlib', 'platstdlib', 'purelib', 'platlib'))] if p})
_START = os.getcwd()
_known = {}


def _theirs(file):
    if file not in _known:
        real = os.path.realpath(file)
        _known[file] = not file.startswith('<') and not real.startswith(_LIBS) and not {'site-packages', 'dist-packages'} & set(real.split(os.sep))
    return _known[file]


# ---------- showing values ----------
# Nothing here runs the student's own methods: a __repr__ or property might print, loop or change something.
_PLAIN = (int, float, complex, bool, type(None), str, bytes, bytearray, range)
_SAFE = {'datetime', 'decimal', 'fractions', 'pathlib', 'uuid', '_io', 're', 'random', 'array', 'ipaddress', 'zoneinfo', '_strptime', 'itertools'}
_LISTS = (list, tuple, set, frozenset, collections.deque)


def _cut(text, n):
    text = ' '.join(text.split('\n')) if '\n' in text else text
    return text if len(text) <= n else text[:n - 1] + '…'


def _lib(v):
    return (type(v).__module__ or '').split('.')[0] if isinstance(type(v).__module__, str) else ''


def _fields(v):
    out = {}
    for c in reversed(type(v).__mro__):
        slots = c.__dict__.get('__slots__', ())
        for s in [slots] if isinstance(slots, str) else list(slots):
            d = c.__dict__.get('_%s%s' % (c.__name__.lstrip('_'), s) if s.startswith('__') and not s.endswith('__') else s)
            if isinstance(d, types.MemberDescriptorType):
                try:
                    out[s] = d.__get__(v)
                except AttributeError:
                    pass
    try:
        d = object.__getattribute__(v, '__dict__')
        if isinstance(d, dict):
            out.update((k, x) for k, x in d.items() if isinstance(k, str))
    except AttributeError:
        pass
    return out


def _private(name, v):      # Python stores self.__age as _Dog__age
    for c in type(v).__mro__:
        start = '_%s__' % c.__name__.lstrip('_')
        if name.startswith(start):
            return name[len(start) - 2:]
    return name


def _items(v):
    """The things in a list or the like, taken without running anything a subclass may have changed."""
    for t in _LISTS:
        if isinstance(v, t):
            return t.__len__(v), t.__iter__(v)
    return None


def _show(v, deep=0):
    t = type(v)
    if t is str or t is bytes or t is bytearray:
        s = repr(v[:300]) if len(v) > 300 else repr(v)
        return _cut(s, 200 if not deep else 40)
    if t is int and v.bit_length() > 2000:
        return 'a whole number with about %d digits' % (v.bit_length() * 0.30103)
    if t in _PLAIN:
        return repr(v)
    if isinstance(v, type):
        return 'class ' + v.__name__
    if isinstance(v, (types.FunctionType, types.BuiltinFunctionType, types.MethodType)):
        return 'function ' + getattr(v, '__name__', '')
    if isinstance(v, types.ModuleType):
        return 'module ' + str(v.__dict__.get('__name__', ''))
    if isinstance(v, types.GeneratorType):
        return 'generator'
    if isinstance(v, dict):
        if deep > 2:
            return '{…}' if dict.__len__(v) else '{}'
        out, size = [], 0
        for k, x in dict.items(v):
            if len(out) >= (30 if not deep else 6) or size > 160:
                out.append('…')
                break
            out.append('%s: %s' % (_show(k, deep + 1), _show(x, deep + 1)))
            size += len(out[-1])
        return '{%s}' % ', '.join(out)
    held = _items(v)
    if held:
        n, each = held
        a, b = {list: '[]', tuple: '()', collections.deque: '[]'}.get(next(k for k in _LISTS if isinstance(v, k)), '{}')
        if not n:
            return 'set()' if a == '{' else a + b
        if deep > 2:
            return a + '…' + b
        out, size = [], 0
        for x in each:
            if len(out) >= (40 if not deep else 8) or size > 160:
                out.append('…')
                break
            out.append(_show(x, deep + 1))
            size += len(out[-1])
        return a + ', '.join(out) + (',' if a == '(' and n == 1 else '') + b
    lib, name = _lib(v), t.__name__
    if lib == 'numpy' and name == 'ndarray':
        return _cut(' '.join(repr(v).split()), 160) if v.size <= 60 else '%s values, shape %s' % (format(v.size, ','), ' × '.join(map(str, v.shape)))
    if lib == 'pandas' and name == 'DataFrame':
        return '%s rows, %s columns' % tuple(format(n, ',') for n in v.shape)
    if lib == 'pandas' and name in ('Series', 'Index', 'RangeIndex'):
        return '%s values: %s' % (format(len(v), ','), _cut(', '.join(_show(x, 2) for x in list(v[:8])), 120))
    if lib in _SAFE or lib == 'numpy' or lib == 'pandas':
        return _cut(repr(v), 160)
    if isinstance(v, BaseException):
        return _cut('%s(%s)' % (name, ', '.join(_show(a, deep + 1) for a in v.args[:4])), 160)
    mine = _fields(v)
    if '_name_' in mine and '_value_' in mine:
        return '%s.%s' % (name, mine['_name_'])
    if deep > 1 or not mine:
        return name
    return _cut('%s(%s)' % (name, ', '.join('%s=%s' % (_private(k, v), _show(x, deep + 2)) for k, x in list(mine.items())[:6])), 160)


class _Writer:
    """Turns variables into rows. Looks a few levels deep, and gives up politely on anything enormous."""
    def __init__(self):
        self.left = 2500
        self.until = time.monotonic() + .4

    def row(self, name, v, level=0, above=()):
        self.left -= 1
        try:
            r = {'name': name, 'type': type(v).__name__ if v is not None else '', 'value': _show(v)}
            if id(v) not in above:
                self.open(r, v, level, above + (id(v),))
        except Exception:
            r = {'name': name, 'type': type(v).__name__, 'value': '?'}
        return r

    def open(self, r, v, level, above):
        kids, total = [], 0
        limit = 100 if level == 0 else 30
        t = type(v)
        if t in _PLAIN or isinstance(v, (type, types.FunctionType, types.BuiltinFunctionType, types.MethodType, types.ModuleType)):
            return
        lib = _lib(v)
        if isinstance(v, dict):
            total, pairs = dict.__len__(v), ((_show(k, 1), x) for k, x in dict.items(v))
        elif _items(v):
            total, each = _items(v)
            pairs = ((str(i), x) for i, x in enumerate(each))
        elif lib == 'pandas' and t.__name__ == 'DataFrame':
            total, pairs = v.shape[1], ((str(c), v.iloc[:, i]) for i, c in enumerate(v.columns))
        elif lib == 'pandas' and t.__name__ == 'Series':
            total, pairs = len(v), ((_show(k, 1), x) for k, x in v.iloc[:limit].items())
        elif lib == 'numpy' and t.__name__ == 'ndarray' and v.ndim:
            total, pairs = len(v), ((str(i), v[i]) for i in range(min(len(v), limit)))
        elif lib in _SAFE or lib in ('numpy', 'pandas') or isinstance(v, BaseException):
            return
        else:
            mine = _fields(v)
            if '_name_' in mine and '_value_' in mine:
                return
            total, pairs = len(mine), ((_private(k, v), x) for k, x in mine.items())
        if not total:
            return
        if level < 4:
            for name, x in pairs:
                if len(kids) >= limit or self.left <= 0 or time.monotonic() > self.until:
                    break
                kids.append(self.row(name, x, level + 1, above))
        r['kids'] = kids
        r['more'] = total - len(kids)


def _rows(frame, top, writer):
    names, out = frame.f_locals, []
    whole = frame.f_code.co_name == '<module>'
    for k in sorted(list(names), key=lambda k: k not in ('self', 'cls')):
        if not isinstance(k, str) or k.startswith(('__', '.')) or whole and k.startswith('_'):
            continue
        v = names[k]
        if whole and isinstance(v, (type, types.ModuleType, types.FunctionType, types.BuiltinFunctionType)) or isinstance(v, types.ModuleType):
            continue
        if whole and _lib(v) in ('__future__', 'typing'):
            continue
        out.append(writer.row(k, v))
    if top and not whole and '__return__' in names:
        out.append(writer.row('gives back', names['__return__']))
    return out


def _name(code):
    name = getattr(code, 'co_qualname', code.co_name).replace('<locals>.', '')
    return os.path.basename(code.co_filename) if name == '<module>' else name.replace('<lambda>', 'lambda').replace('<listcomp>', 'list')


class Debugger(pdb.Pdb):
    def stop_here(self, frame):
        return _theirs(frame.f_code.co_filename) and super().stop_here(frame)

    def lookupmodule(self, filename):
        # Tinker names files from the open folder, but pdb only looks beside the program being run.
        near = os.path.join(_START, filename)
        return os.path.realpath(near) if filename.endswith('.py') and os.path.isfile(near) else super().lookupmodule(filename)

    def setup(self, f, tb=None):
        found = super().setup(f, tb)
        try:
            if tb is not None or not _theirs(self.curframe.f_code.co_filename):
                # A crash inside a library counts as a crash on the student's line that called it.
                i = max((i for i, (fr, _) in enumerate(self.stack) if _theirs(fr.f_code.co_filename)), default=None)
                if i is not None and i != self.curindex:
                    self.curindex, self.curframe = i, self.stack[i][0]
                    self.curframe_locals = self.curframe.f_locals
            self._tell(tb)
        except Exception as e:
            if os.environ.get('TINKER_VARS_CHECK'):
                raise
            del e
        return found

    def _tell(self, tb):
        to = os.environ.get('TINKER_VARS')
        if not to or not os.path.isdir(os.path.dirname(to)):
            return
        writer, frames = _Writer(), []
        shown = [(i, fr, line) for i, (fr, line) in enumerate(self.stack[:self.curindex + 1]) if _theirs(fr.f_code.co_filename)][::-1]
        for n, (i, fr, line) in enumerate(shown[:40]):
            frames.append({'i': i, 'name': _name(fr.f_code), 'file': os.path.realpath(fr.f_code.co_filename), 'line': line, 'rows': _rows(fr, n == 0, writer)})
        error = self.curframe.f_locals.get('__exception__') if tb is None else sys.exc_info()[:2]
        if isinstance(error, tuple) and len(error) == 2 and error[0]:
            kind, value = error
            error = '%s: %s' % (kind.__name__, _cut(', '.join(a if isinstance(a, str) else _show(a) for a in value.args), 300)) if isinstance(value, BaseException) and value.args else kind.__name__
        else:
            error = ''
        with open(to + '.tmp', 'w', encoding='utf-8') as f:
            json.dump({'depth': len(self.stack), 'frames': frames, 'error': error, 'over': tb is not None}, f)
        os.replace(to + '.tmp', to)


def main():
    pdb.Pdb = Debugger
    pdb.main()


if __name__ == '__main__':
    import tinker_debug      # pdb empties __main__ for the student's program
    tinker_debug.main()
