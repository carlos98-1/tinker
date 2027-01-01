"""Measures how the work a function does grows with its input, for Tinker.
Started as: python3 -m tinker_speed list|measure, with the question as JSON on standard input. The answer is one line of JSON."""
import ast
import builtins
import copy
import json
import math
import os
import random
import string
import sys
import threading
import time
import types

MOST_STEPS, MOST_TIME, LONGEST, ALL = 200_000, .8, 65536, 9
KINDS = ('list', 'sorted', 'number', 'text', 'missing', 'fixed')


class Enough(BaseException):
    pass


def functions(tree):
    out = []
    for f in tree.body:
        if not isinstance(f, ast.FunctionDef):
            continue
        a, plain = f.args, len(f.args.posonlyargs + f.args.args) - len(f.args.defaults)
        names = [x.arg for x in a.posonlyargs + a.args]
        out.append({'name': f.name, 'line': f.lineno, 'args': names[:plain], 'more': names[plain:],
                    'no': 'it needs arguments given by name' if any(d is None for d in a.kw_defaults) else ''})
    return out


def load(path):
    """The file's functions, classes, imports and values, without running the program itself."""
    with open(path, 'rb') as f:
        tree = ast.parse(f.read(), path)
    main = types.ModuleType('__main__')
    main.__file__ = path
    sys.modules['__main__'] = main
    lost = {}
    for node in tree.body:
        if not isinstance(node, (ast.Import, ast.ImportFrom, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Assign, ast.AnnAssign)):
            continue
        try:
            exec(compile(ast.Module([node], []), path, 'exec'), main.__dict__)
        except Exception as e:
            for n in ast.walk(node):
                if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store):
                    lost[n.id] = e
                elif isinstance(n, ast.alias):
                    lost[(n.asname or n.name).split('.')[0]] = e
    return tree, main, lost


def fresh(main):
    """Gives a function that makes the file forget what earlier calls left behind: caches, lists and dictionaries, and default values."""
    values, defaults, caches = [], [], []
    for k, v in list(main.__dict__.items()):
        if k.startswith('__'):
            continue
        if callable(getattr(v, 'cache_clear', None)):
            caches.append(v)
        f = getattr(v, '__wrapped__', v)
        if isinstance(f, types.FunctionType) and f.__defaults__ and any(isinstance(d, (list, dict, set)) for d in f.__defaults__):
            defaults.append((f, f.__defaults__))
        try:
            if isinstance(v, (list, dict, set)) and len(v) <= 10000 or v is None or type(v) in (int, float, str, bool, tuple):
                values.append((k, v, copy.deepcopy(v)))
        except Exception:
            pass
    first = [(f, copy.deepcopy(d)) for f, d in defaults]

    def again():
        for c in caches:
            c.cache_clear()
        for f, d in first:
            f.__defaults__ = copy.deepcopy(d)
        for k, v, was in values:
            if isinstance(v, (list, dict, set)):          # the same object, in case something else holds it too
                v.clear()
                (v.extend if isinstance(v, list) else v.update)(copy.deepcopy(was))
            main.__dict__[k] = v
    return again


class BadValue(Exception):
    pass


def make(kind, n, rng, fixed):
    if kind == 'list':
        return [rng.randrange(n * 10 + 1) for _ in range(n)]
    if kind == 'sorted':
        return sorted(rng.randrange(n * 10 + 1) for _ in range(n))
    if kind == 'number':
        return n
    if kind == 'text':
        return ''.join(rng.choice(string.ascii_lowercase) for _ in range(n))
    if kind == 'missing':
        return -1
    try:
        return ast.literal_eval(fixed.strip())
    except Exception:
        raise BadValue(fixed[:80]) from None


def once(fn, path, args, count):
    """Runs the function. Gives (steps, seconds). A step is one line of the person's own file."""
    steps, begun = 0, time.perf_counter()

    def line(frame, event, arg):
        nonlocal steps
        if event == 'line':
            steps += 1
            if steps > MOST_STEPS or not steps & 255 and time.perf_counter() - begun > MOST_TIME:
                raise Enough
        return line

    def call(frame, event, arg):
        if time.perf_counter() - begun > MOST_TIME:
            raise Enough
        return line if frame.f_code.co_filename == path else None
    if count:
        sys.settrace(call)
    try:
        r = fn(*args)
        if isinstance(r, types.GeneratorType):
            for _ in r:
                pass
    finally:
        sys.settrace(None)
    return steps, time.perf_counter() - begun


def measure(ask):
    path = os.path.realpath(ask['path'])
    tree, main, lost = load(path)
    fn = getattr(main, ask['name'], None)
    if not callable(fn):
        raise LookupError(ask['name'])
    kinds, again = ask['args'], fresh(main)
    end = time.monotonic() + ALL

    def at(n, count=True):
        total, trials = 0, 3 if count and any(k['kind'] in ('list', 'sorted', 'text') for k in kinds) else 1
        for t in range(trials):
            rng = random.Random(n * 31 + t)
            random.seed(t)
            again()
            steps, secs = once(fn, path, [make(k['kind'], n, rng, k.get('fixed', '')) for k in kinds], count)
            total += steps if count else secs
        return total / trials

    got, big, small, error = {}, 0, None, None
    n = 1
    while n <= LONGEST and time.monotonic() < end - 4.5:          # doubling, until it is too much
        try:
            got[n] = at(n)
            big = n
        except (Enough, RecursionError, MemoryError):
            small = n
            break
        except Exception as e:
            error = error or (e, n)
            if n >= 16 and not got:
                break
        n *= 2
    if not got:
        if error:
            raise error[0]
        return {'slow': True}
    if small:                                                    # then find the largest that still fits, and look evenly below it
        low, high = big, small
        while high - low > max(1, low // 12) and time.monotonic() < end - 3.5:
            mid = (low + high) // 2
            try:
                got[mid] = at(mid)
                low = mid
            except (Enough, RecursionError, MemoryError):
                high = mid
            except Exception:
                break
        for i in range(1, 13):
            n = max(1, round(low * i / 12))
            if n not in got and time.monotonic() < end - 2.5:
                try:
                    got[n] = at(n)
                except (Enough, Exception):
                    pass
    times = {}
    for n in sorted(got):
        if time.monotonic() > end:
            break
        try:
            times[n] = min(at(n, False) for _ in range(3))
        except (Enough, Exception):
            pass
    return {'points': [[n, got[n], times.get(n)] for n in sorted(got)]}


# The usual suspects, simplest first.
CURVES = [('1', lambda n: 0), ('log n', lambda n: math.log2(n)), ('√n', math.sqrt), ('n', lambda n: n), ('n log n', lambda n: n * math.log2(n)),
          ('n²', lambda n: n * n), ('n² log n', lambda n: n * n * math.log2(n)), ('n³', lambda n: n ** 3), ('n⁴', lambda n: n ** 4), ('2ⁿ', None), ('n!', lambda n: math.gamma(n + 1))]


def fit(xs, ys, f):
    """The best a + b·f(n), judged by how far off it is compared with the size of each value."""
    fs = [f(x) for x in xs]
    w = [1 / max(y, 1e-12) ** 2 for y in ys]
    sw, sf, sy = sum(w), sum(a * b for a, b in zip(w, fs)), sum(a * b for a, b in zip(w, ys))
    sff, sfy = sum(a * b * b for a, b in zip(w, fs)), sum(a * b * c for a, b, c in zip(w, fs, ys))
    d = sw * sff - sf * sf
    b = (sw * sfy - sf * sy) / d if d > 1e-12 * sw * sff and sff else 0
    a = (sy - b * sf) / sw
    off = math.sqrt(sum(((a + b * q - y) / max(y, 1e-12)) ** 2 for q, y in zip(fs, ys)) / len(xs))
    return off, a, b


def name(points):
    """(Big-O, how far off, the curve's own points) for [[n, amount], ...]."""
    top = points[-1][0]
    p = [q for q in points if q[0] >= max(2, top / 40 if top > 400 else 3 if top > 12 else 2)] or points
    if len(p) < 4:
        return None
    xs, ys = [q[0] for q in p], [q[1] for q in p]
    if max(ys) <= min(ys) * 1.02 + 2:
        return '1', 0, [[x, sum(ys) / len(ys)] for x in xs]
    best = []
    for label, f in CURVES[1:]:
        if label == 'n!' and top > 15 or label == '2ⁿ' and top > 400:
            continue
        for base in ([1.3, 1.4142, 1.5, 1.618, 1.8, 2, 2.5, 3, 4] if f is None else [0]):
            g = (lambda n, base=base: base ** n) if f is None else f
            try:
                off, a, b = fit(xs, ys, g)
            except OverflowError:
                continue
            if b > 0:
                best.append((off, label, [[x, a + b * g(x)] for x in xs]))
    if not best:
        return None
    least = min(b[0] for b in best)
    for off, label, line in best:                     # the simplest one that is about as good as the best
        if off <= least * 1.25 + .004:
            return label, off, line


def answer(ask):
    if ask['do'] == 'list':
        with open(ask['path'], 'rb') as f:
            return {'functions': functions(ast.parse(f.read(), ask['path']))}
    r = measure(ask)
    if 'points' in r:
        p = r['points']
        r['steps'] = name([[n, s] for n, s, t in p])
        t = [[n, t * 1e9] for n, s, t in p if t and t > 2e-5]
        r['time'] = name(t) if len(t) >= 5 and t[-1][1] > 2e6 else None
    return r


def main():
    out = os.fdopen(os.dup(1), 'w', encoding='utf-8')
    nothing = os.open(os.devnull, os.O_WRONLY)
    ask = json.loads(sys.stdin.read())
    os.dup2(nothing, 1)
    os.dup2(nothing, 2)
    sys.stdout = sys.stderr = open(os.devnull, 'w', encoding='utf-8')

    def no_input(*a):
        raise EOFError('it asks a question with input()')
    builtins.input = no_input
    folder = os.path.dirname(os.path.realpath(ask['path']))
    sys.path[0] = folder
    sys.setrecursionlimit(6000)
    threading.stack_size(256 * 1024 * 1024)
    box = []

    def work():
        try:
            box.append(answer(ask))
        except BaseException as e:
            line = e.lineno if isinstance(e, SyntaxError) and e.filename == ask['path'] else None
            tb = e.__traceback__
            while tb:
                if tb.tb_frame.f_code.co_filename == os.path.realpath(ask['path']):
                    line = tb.tb_lineno
                tb = tb.tb_next
            box.append({'error': type(e).__name__, 'text': str(e)[:300], 'line': line})
    t = threading.Thread(target=work, daemon=True)
    t.start()
    t.join()
    out.write(json.dumps(box[0]) + '\n')
    out.flush()
    os._exit(0)


if __name__ == '__main__':
    import tinker_speed      # the student's file takes the name __main__
    tinker_speed.main()
