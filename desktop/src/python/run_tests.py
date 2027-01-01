"""Runs the student's Python tests and says what happened, one JSON event per line. ../main/tests.js starts it once for each folder of tests.

It uses pytest for files written for pytest, and Python's own unittest for the rest. Must keep working on Python 3.9.
"""
import ast, codecs, importlib, importlib.util, io, json, os, re, signal, sys, sysconfig, threading, time, traceback, unittest

sys.path.pop(0)       # the folder this file is in
sys.dont_write_bytecode = True
with open(sys.argv[1], encoding='utf-8') as f:
    SPEC = json.load(f)
sys.argv[1:] = []
ROOT, TOKEN, WANTED = SPEC['root'], SPEC['token'], SPEC['wanted']       # WANTED: file -> class -> names
# Events go out through a copy of the real output. Anything else written there ends up with the errors, so it can't get in between.
REAL = os.dup(1)
os.dup2(2, 1)
HELD = os.dup(0)
os.dup2(os.open(os.devnull, os.O_RDONLY), 0)
LOCK = threading.RLock()


def hold():       # Tinker holds the other end of this open. When Tinker goes, for whatever reason, so do the tests.
    while os.read(HELD, 100):
        pass
    if os.getpgrp() == os.getpid():
        os.killpg(0, signal.SIGKILL)
    os._exit(9)


def say(event, **more):
    with LOCK:
        TAP.send()
        data = ('\n' + TOKEN + json.dumps({'e': event, **{k: v for k, v in more.items() if v is not None}}) + '\n').encode()
        while data:
            data = data[os.write(REAL, data):]


class Tap(io.RawIOBase):
    """What the tests print, passed on a few times a second so a test that never ends still shows it."""
    MOST = 200000

    def __init__(self):
        self.now, self.sent, self.decoder = bytearray(), 0, codecs.getincrementaldecoder('utf-8')('replace')

    def writable(self):
        return True

    def write(self, data):
        with LOCK:
            if self.sent <= self.MOST:
                self.now += bytes(data)
                if len(self.now) > 8000:
                    self.send()
        return len(data)

    def send(self):
        if not self.now:
            return
        text, self.now = self.decoder.decode(bytes(self.now)), bytearray()
        self.sent += len(text)
        if text:
            say('print', text=text + ('\n… and more, which isn’t shown.' if self.sent > self.MOST else ''))

    def fresh(self):
        with LOCK:
            self.send()
            self.sent = 0


TAP = Tap()


def often():
    while True:
        time.sleep(.08)
        with LOCK:
            TAP.send()


# ---------- what went wrong ----------
def show(value):
    text = isinstance(value, str)
    try:
        v = value if text else repr(value)
    except Exception:
        v = 'something that can’t be shown'
    return {'v': v[:20000] + ('…' if len(v) > 20000 else ''), 'type': type(value).__name__, **({'s': True} if text else {})}


def own(path):
    """The student's own files, not libraries: their path from the open folder."""
    path = os.path.realpath(path) if path and os.path.isabs(path) else os.path.join(ROOT, path or '<')
    rel = path[len(ROOT) + 1:] if path.startswith(ROOT + os.sep) else ''
    return rel if rel and not re.search(r'(^|/)(site-packages|\.venv|venv)/|^<', rel) else None


def plain_value(node):
    try:
        ast.literal_eval(node)
        return True
    except Exception:
        return False


def expected_side(path, line, count):
    """Which of two compared things is the expected one, 0 or 1. Written-out values are, and so are names such as `expected`."""
    try:
        with open(path, encoding='utf-8') as f:
            tree = ast.parse(f.read())
    except Exception:
        return 1
    pair = None
    for n in ast.walk(tree):
        if isinstance(n, (ast.Assert, ast.Call)) and n.lineno <= line <= n.end_lineno:
            if isinstance(n, ast.Assert) and isinstance(n.test, ast.Compare) and len(n.test.ops) == 1 and count == 0:
                pair = [n.test.left, n.test.comparators[0]]
            elif isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and re.match('assert', n.func.attr) and len(n.args) >= 2 and count:
                pair = n.args[:2]
    if not pair:
        return 1
    sure = [2 if plain_value(p) else 1 if isinstance(p, ast.Name) and re.search('expect|want|correct|answer$', p.id) else 0 for p in pair]
    return 0 if sure[0] > sure[1] else 1


NAMES = ('first', 'second', 'member', 'container', 'expr1', 'expr2', 'expr', 'obj', 'cls', 'a', 'b', 'text', 'unexpected_regex', 'expected_regex')


def fail(exc, tb, compared=None):
    frames, code, call, args = [], None, None, {}
    before = None
    while tb:
        f = tb.tb_frame
        path = own(f.f_code.co_filename)
        if path:
            frames.append({'path': path, 'line': tb.tb_lineno, 'name': f.f_code.co_name})
            before = (f.f_code.co_filename, tb.tb_lineno)
            call = None
        elif before and call is None and f.f_globals.get('__name__') == 'unittest.case':
            call, args = f.f_code.co_name, {k: v for k, v in f.f_locals.items() if k in NAMES or k == 'msg'}
        tb = tb.tb_next
    out = {'type': type(exc).__name__, 'wrong': isinstance(exc, AssertionError) or type(exc).__name__ == 'Failed'}
    try:
        out['message'] = str(exc)[:20000]
    except Exception:
        pass
    if isinstance(exc, SyntaxError):
        path = own(exc.filename)
        if path:
            frames.append({'path': path, 'line': exc.lineno or 1, 'name': ''})
        out['message'] = exc.msg
    if isinstance(exc, ImportError):
        out['missing'] = exc.name
    if before and isinstance(exc, AssertionError):
        with open(before[0], encoding='utf-8', errors='replace') as f:
            lines = f.read().split('\n')
        code = lines[before[1] - 1].strip() if before[1] <= len(lines) else None
        if call and re.match('assert', call):
            out['call'], out['args'] = call, {k: show(v) for k, v in args.items() if k != 'msg'}
            note = args.get('msg')
            if isinstance(note, str) and note == out.get('message'):       # unittest has already put its own words in front
                note = note.split(' : ', 1)[1] if ' : ' in note else None
            if note is not None:
                out['note'] = str(note)[:2000]
            if 'first' in args and 'second' in args:
                out['side'] = expected_side(before[0], before[1], 2)
        elif compared and re.search(r'^assert\b', out.get('message', ''), re.M):
            note = re.split(r'^assert\b', out['message'], maxsplit=1, flags=re.M)[0].strip()       # the student's own words come first
            out['call'], out['args'] = compared[0], {'first': compared[1], 'second': compared[2]}
            about = [x['type'].startswith('Approx') for x in compared[1:]]
            out['side'] = about.index(True) if any(about) else expected_side(before[0], before[1], 0)
            if note:
                out['note'] = note
        elif code.startswith('assert'):
            out['code'] = code
    out['frames'] = frames[::-1][:12]
    try:
        whole = traceback.TracebackException(type(exc), exc, exc.__traceback__)
        seen = whole
        for _ in range(6):
            if not seen:
                break
            keep = [s for s in seen.stack if own(s.filename) or not re.search(r'[/\\](unittest|_pytest|pluggy|importlib)[/\\]|^<frozen|run_tests\.py$', s.filename)]
            seen.stack = traceback.StackSummary.from_list(keep[:30] + keep[-10:] if len(keep) > 40 else keep)
            seen = seen.__cause__ or seen.__context__
        out['trace'] = ''.join(whole.format())[:60000].strip()
    except Exception:
        out['trace'] = f"{out['type']}: {out.get('message', '')}"
    return out


def paths_for(file):
    """Where imports are looked for: beside the test (or above its package), then the open folder, then src."""
    top, names = os.path.dirname(file), [os.path.splitext(os.path.basename(file))[0]]
    while os.path.exists(os.path.join(top, '__init__.py')) and top.startswith(ROOT + os.sep):
        names.insert(0, os.path.basename(top))
        top = os.path.dirname(top)
    for p in (os.path.join(ROOT, 'src'), ROOT, top):
        if os.path.isdir(p):
            if p in sys.path:
                sys.path.remove(p)
            sys.path.insert(0, p)
    # A file of the student's called queue.py, say, comes before Python's own once their code asks for it, as it does when they run it.
    for p in {top, ROOT}:
        for n in os.listdir(p):
            n = n[:-3] if n.endswith('.py') else ''
            m = sys.modules.get(n)
            if m and n not in ('sys', 'os', 'io', 'builtins', 'unittest', 'pytest') and getattr(m, '__file__', None) and not own(m.__file__):
                del sys.modules[n]
    return '.'.join(names)


# ---------- unittest ----------
class Result(unittest.TestResult):
    def startTest(self, test):
        super().startTest(test)
        self.state, self.began, self.extra = 'passed', time.perf_counter(), {}
        TAP.fresh()
        say('start', **test.tinker)

    def stopTest(self, test):
        super().stopTest(test)
        say('end', **test.tinker, state=self.state, ms=(time.perf_counter() - self.began) * 1000, **self.extra)

    def bad(self, test, err):
        it = getattr(test, 'tinker', None)
        if it:
            self.state, self.extra = 'failed', self.extra if 'fail' in self.extra else {'fail': fail(err[1], err[2])}
            return
        m = re.match(r'(setUpClass|tearDownClass|setUpModule|tearDownModule) \((.+)\)$', test.id())       # something around the tests, not one of them
        path, cls = self.classes.get(m[2], (None, None)) if m else (None, None)
        if path:
            say('end', path=path, cls=cls, state='failed', where=m[1], fail=fail(err[1], err[2]))
        else:
            say('trouble', fail=fail(err[1], err[2]))

    addFailure = addError = bad

    def addSkip(self, test, reason):
        it = getattr(test, 'tinker', None)
        if it:
            self.state, self.extra = 'skipped', {'why': reason}
            return
        m = re.match(r'\w+ \((.+)\)$', test.id())
        path, cls = self.classes.get(m[1], (None, None)) if m else (None, None)
        if path:
            say('end', path=path, cls=cls, state='skipped', why=reason)

    def addExpectedFailure(self, test, err):
        self.extra = {'why': 'This test is marked as expected to fail, and it did.'}

    def addUnexpectedSuccess(self, test):
        self.state, self.extra = 'failed', {'why': 'This test is marked as expected to fail, but it passed. Remove @expectedFailure if it works now.'}

    def addSubTest(self, test, sub, err):
        what = fail(err[1], err[2]) if err else None       # first, as unittest shortens the traceback
        super().addSubTest(test, sub, err)
        words = [str(sub._message)] if isinstance(sub._message, str) else []
        name = ', '.join(words + [f'{k}={v!r}' for k, v in sub.params.items()]) or 'part'
        if err:
            self.state = 'failed'
        say('end', **test.tinker, part=name[:200], state='failed' if err else 'passed', fail=what)


def by_unittest(wanted):
    suite, result = unittest.TestSuite(), Result()
    result.classes = {}
    for path, classes in wanted.items():
        file = os.path.join(ROOT, path)
        try:
            name = paths_for(file)
            if '.' in name:
                importlib.import_module(name.rsplit('.', 1)[0])
            spec = importlib.util.spec_from_file_location(name, file)
            module = sys.modules[name] = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
        except BaseException as e:
            say('broken', path=path, fail=fail(e, e.__traceback__))
            continue
        result.classes[name] = (path, None)
        tests = unittest.TestSuite()
        for cls, names in classes.items():
            found = module
            for bit in cls.split('.'):
                found = getattr(found, bit, None)
            if not (isinstance(found, type) and issubclass(found, unittest.TestCase)):
                continue
            result.classes[unittest.util.strclass(found)] = (path, cls)
            for n in names:
                if callable(getattr(found, n, None)):
                    test = found(n)
                    test.tinker = {'path': path, 'cls': cls, 'name': n}
                    tests.addTest(test)
        suite.addTest(tests)
    suite.run(result)


# ---------- pytest ----------
def by_pytest(pytest):
    real, quiet = sys.stdout, io.StringIO()

    class Watch:
        about = last = compared = None
        state, extra, ms, lost = 'passed', {}, 0, {}

        @pytest.hookimpl(tryfirst=True)
        def pytest_sessionstart(self, session):
            sys.stdout = sys.stderr = real

        def pytest_collection_modifyitems(self, config, items):
            keep = []
            for item in items:
                path = own(str(getattr(item, 'path', None) or item.fspath))
                cls = '.'.join(n.name for n in item.listchain() if isinstance(n, pytest.Class))
                name = getattr(item, 'originalname', None) or item.name.split('[')[0]
                if name in WANTED.get(path, {}).get(cls, ()):
                    item.tinker = {'path': path, 'cls': cls, 'name': name, **({'part': item.name[len(name):].strip('[]')} if item.name != name else {})}
                    keep.append(item)
            items[:] = keep

        @pytest.hookimpl(tryfirst=True)
        def pytest_runtest_protocol(self, item, nextitem):
            self.about, self.last, self.compared, self.state, self.extra, self.ms = item.tinker, None, None, 'passed', {}, 0
            TAP.fresh()
            say('start', **item.tinker)

        @pytest.hookimpl(tryfirst=True)
        def pytest_assertrepr_compare(self, config, op, left, right):
            self.compared = (op, show(left), show(right))

        @pytest.hookimpl(hookwrapper=True)
        def pytest_runtest_makereport(self, item, call):
            yield
            self.last = fail(call.excinfo.value, call.excinfo.tb, self.compared) if call.excinfo else None
            self.compared = None

        def pytest_runtest_logreport(self, report):
            why = report.longrepr[2] if report.skipped and isinstance(report.longrepr, tuple) else str(report.longrepr or '') if report.skipped else None
            if hasattr(report, 'context'):       # one part of a test, made with subTest or subtests
                words = [report.context.msg] if report.context.msg else []
                name = ', '.join(words + [f'{k}={v!r}' if isinstance(v, (int, float)) else f'{k}={v}' for k, v in report.context.kwargs.items()]) or 'part'
                say('end', **{**self.about, 'part': name[:200]}, state=report.outcome, fail=self.last if report.failed else None)
                return
            self.ms += report.duration * 1000
            if report.failed and self.state != 'failed':
                self.state, self.extra = 'failed', {'fail': self.last} if self.last else {'why': str(report.longrepr)[:2000]}
            elif report.skipped and self.state == 'passed':
                self.state, self.extra = ('passed', {'why': 'This test is marked as expected to fail, and it did.'}) if hasattr(report, 'wasxfail') else ('skipped', {'why': re.sub(r'^Skipped: ', '', why)})
            if report.when == 'teardown':
                say('end', **self.about, state=self.state, ms=self.ms, **self.extra)

        def pytest_collectreport(self, report):
            if not report.failed:
                return
            path = report.nodeid.split('::')[0]
            e = self.lost.get(report.nodeid)
            say('broken', path=path if path in WANTED else next(iter(WANTED)), fail=fail(e, e.__traceback__) if e else {'type': 'Error', 'message': str(report.longrepr), 'frames': [], 'trace': str(report.longrepr)})

        @pytest.hookimpl(hookwrapper=True)
        def pytest_make_collect_report(self, collector):       # pytest keeps only its own words for what stopped a file loading
            report = (yield).get_result()
            excinfo = getattr(getattr(report, 'call', None), 'excinfo', None)
            if excinfo:
                self.lost[report.nodeid] = excinfo.value.__cause__ or excinfo.value

    for path in WANTED:
        paths_for(os.path.join(ROOT, path))
    sys.stdout = sys.stderr = quiet
    more = ['-n0'] if importlib.util.find_spec('xdist') else []
    try:
        code = pytest.main(['-s', '-p', 'no:cacheprovider', '-p', 'no:faulthandler', '--rootdir', ROOT, *more, *(os.path.join(ROOT, p) for p in WANTED)], plugins=[Watch()])
    finally:
        sys.stdout = sys.stderr = real
    if code in (3, 4):
        text = quiet.getvalue().strip()
        say('trouble', fail={'type': 'pytest', 'message': next((l for l in text.split('\n') if 'rror' in l), 'pytest couldn’t start.'), 'frames': [], 'trace': text[-8000:]})


def main():
    sys.stdout = sys.stderr = io.TextIOWrapper(TAP, encoding='utf-8', errors='replace', write_through=True)
    if SPEC['pytest']:
        try:
            pytest = importlib.import_module('pytest')
        except ImportError:
            managed = sys.prefix == sys.base_prefix and os.path.exists(os.path.join(sysconfig.get_path('stdlib'), 'EXTERNALLY-MANAGED'))
            say('nopytest', command='python3 -m pip install ' + ('--user --break-system-packages ' if managed else '') + 'pytest')
            unit = {p: {c: n for c, n in cs.items() if c in SPEC['unit'].get(p, [])} for p, cs in WANTED.items()}
            return by_unittest({p: cs for p, cs in unit.items() if cs})
        return by_pytest(pytest)
    by_unittest(WANTED)


for job in (hold, often):
    threading.Thread(target=job, daemon=True).start()
main()
say('done')
os._exit(0)       # whatever threads the tests left behind end here
