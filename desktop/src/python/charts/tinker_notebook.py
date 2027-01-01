"""Runs the cells of a notebook for Tinker, without needing Jupyter. Requests come in on one pipe and answers go out on another,
one line of JSON each, so whatever the cells print can't be mistaken for them."""
import ast
import base64
import builtins
import collections
import io
import json
import linecache
import os
import re
import shlex
import signal
import subprocess
import sys
import threading
import time
import traceback
import types

_in = _out = None
_me = os.path.abspath(__file__)


# Everything Tinker is told goes through this line, and only the thread below writes it. So a cell that prints in a loop sends
# a few big pieces instead of thousands of small ones, and stopping a cell never cuts a message in half.
_line, _wake, _idle = collections.deque(), threading.Event(), threading.Event()
_MOST = 300_000      # characters one cell may print
_said = 0


def _send(**what):
    _idle.clear()
    _line.append(what)
    _wake.set()


def _writer():
    while True:
        _wake.wait()
        _wake.clear()
        while _line:
            what = _line.popleft()
            if what['e'] == 'out':
                parts = [what['text']]
                while _line and _line[0]['e'] == 'out' and _line[0]['name'] == what['name']:
                    parts.append(_line.popleft()['text'])
                what['text'] = ''.join(parts)
            _out.write(json.dumps(what) + '\n')
            _out.flush()
            if what['e'] == 'out' and not _line:
                time.sleep(.03)
        if not _line:
            _idle.set()


class _Said(io.TextIOBase):
    """Stands in for the screen."""
    encoding, errors = 'utf-8', 'replace'

    def __init__(self, name, real):
        self._name, self._real = name, real

    def write(self, text):
        if not isinstance(text, str):
            raise TypeError('write() argument must be str, not ' + type(text).__name__)
        global _said
        if text and _said < _MOST:
            _said += len(text)
            if _said >= _MOST:
                text = text[:5000] + '\nThere was more, which Tinker left out.\n'
            _send(e='out', name=self._name, text=text.encode('utf-8', 'replace').decode('utf-8'))
        return len(text)

    def writable(self):
        return True

    def fileno(self):
        return self._real.fileno()


def _ask(prompt=''):
    _send(e='ask', prompt=str(prompt))
    line = _in.readline()
    if not line:
        raise EOFError
    text = json.loads(line).get('answer', '')
    _send(e='out', name='stdout', text='%s%s\n' % (prompt, text))
    return text


def _look(v):
    """A value in every form the page may want. The plain one always works."""
    data = {}
    for kind, name in (('text/html', '_repr_html_'), ('text/markdown', '_repr_markdown_'), ('image/svg+xml', '_repr_svg_'), ('image/png', '_repr_png_'), ('image/jpeg', '_repr_jpeg_')):
        if isinstance(v, type) or not callable(getattr(type(v), name, None)):
            continue
        try:
            got = getattr(v, name)()
        except Exception:
            continue
        if isinstance(got, tuple):
            got = got[0]
        if isinstance(got, bytes):
            got = base64.b64encode(got).decode()
        if isinstance(got, str) and len(got) < 30_000_000:
            data[kind] = got
    if type(v).__module__.startswith('matplotlib.figure') and hasattr(v, 'savefig'):
        data['image/png'] = _picture(v)
    try:
        data['text/plain'] = _plain(v)
    except KeyboardInterrupt:
        raise
    return data


def _plain(v):
    if type(v) in (list, dict, tuple, set, frozenset):
        import pprint
        text = pprint.pformat(v, width=88, compact=True, **({'sort_dicts': False} if sys.version_info >= (3, 8) else {}))
    else:
        text = repr(v)
    return text if len(text) < 200_000 else text[:200_000] + '…'


def _picture(figure):
    file = io.BytesIO()
    figure.savefig(file, format='png', bbox_inches='tight', dpi=max(144, figure.dpi) if max(figure.get_size_inches()) < 20 else figure.dpi)
    return base64.b64encode(file.getvalue()).decode()


def charts():
    plots = sys.modules.get('matplotlib.pyplot')
    if not plots:
        return
    for n in plots.get_fignums():
        figure = plots.figure(n)
        if figure.get_axes():
            _send(e='show', data={'image/png': _picture(figure), 'text/plain': '<Figure>'})
    plots.close('all')


def display(*things, **_):
    for v in things:
        _send(e='show', data=_look(v))


_SHELL = re.compile(r'^(\s*)([!%])(.*)$')


def _command(line):
    """Lines that start with ! or % are Jupyter's own, not Python's."""
    line = line.strip()
    name = line.split(None, 1)[0] if line else ''
    if name in ('%pip', '%conda') or line.startswith('!pip ') or line.startswith('!pip3 '):
        args = shlex.split(line.split(None, 1)[1]) if ' ' in line else []
        code = subprocess.run([sys.executable, '-m', 'pip'] + args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        print(code.stdout.decode('utf-8', 'replace'), end='')
    elif line.startswith('!'):
        code = subprocess.run(line[1:], shell=True, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        print(code.stdout.decode('utf-8', 'replace'), end='')
    elif name not in ('%matplotlib', '%config', '%load_ext', '%autoreload', '%precision'):
        print('Tinker leaves out %s. It only works in Jupyter.' % name, file=sys.stderr)


def _python(code):
    """The cell with Jupyter's lines turned into calls. Lines inside a longer piece of text are left alone."""
    lines = code.split('\n')
    if lines and lines[0].lstrip().startswith('%%'):
        head = lines[0].split()[0]
        if head not in ('%%time', '%%timeit', '%%capture'):
            raise SyntaxError('Tinker can\'t run %s cells. They only work in Jupyter.' % head)
        lines[0] = ''
    if not any(_SHELL.match(x) for x in lines):
        return '\n'.join(lines)
    try:
        ast.parse('\n'.join(lines))
        return '\n'.join(lines)
    except SyntaxError:
        pass
    inside, quote = False, ''
    for i, x in enumerate(lines):
        m = None if inside else _SHELL.match(x)
        if m:
            lines[i] = '%s__tinker_command__(%r)' % (m.group(1), m.group(2) + m.group(3))
            continue
        for q in re.findall(r"'''|\"\"\"", x):
            if not inside:
                inside, quote = True, q
            elif q == quote:
                inside = False
    return '\n'.join(lines)


def _run(number, code, space):
    name = '<cell %d>' % number
    shown = code.split('\n')
    began = code.lstrip().startswith('%%time') and time.perf_counter()
    linecache.cache[name] = (len(code), None, [x + '\n' for x in shown], name)
    try:
        tree = ast.parse(_python(code), name)
        last = ast.Expression(tree.body.pop().value) if tree.body and isinstance(tree.body[-1], ast.Expr) and not code.rstrip().endswith(';') else None
        exec(compile(tree, name, 'exec'), space)
        if last:
            v = eval(compile(last, name, 'eval'), space)
            if v is not None:
                space['_'] = v
                data = _look(v)
                own = sys.modules.get('matplotlib.pyplot')
                if own and type(v).__module__.startswith('matplotlib.figure'):
                    own.close(v)        # shown once, not twice
                _send(e='result', data=data)
        charts()
        if began:
            print('This cell took %.3g seconds.' % (time.perf_counter() - began))
        return True
    except SystemExit:
        return True
    except BaseException as e:
        tb = e.__traceback__
        while tb and os.path.abspath(tb.tb_frame.f_code.co_filename) == _me:
            tb = tb.tb_next
        lines = traceback.format_exception(type(e), e, tb)
        lines = [re.sub(r'File "<cell (\d+)>", line (\d+)(, in <module>)?', r'Cell \1, line \2', x) for x in lines]
        at, t = None, tb
        while t:
            if t.tb_frame.f_code.co_filename == name:
                at = t.tb_lineno
            t = t.tb_next
        if isinstance(e, SyntaxError) and e.filename == name:
            at = e.lineno
        try:
            said = e.msg if isinstance(e, SyntaxError) else str(e)
        except Exception:
            said = ''
        _send(e='error', name=type(e).__name__, text=said, lines=''.join(lines).rstrip('\n').split('\n'), line=at)
        plots = sys.modules.get('matplotlib.pyplot')
        if plots:
            plots.close('all')
        return False


def main():
    global _in, _out, _said
    _in, _out = open(3, encoding='utf-8'), open(4, 'w', encoding='utf-8')
    for n in (3, 4):
        os.set_inheritable(n, False)
    threading.Thread(target=_writer, daemon=True).start()
    main = types.ModuleType('__main__')
    main.__dict__.update(display=display, __tinker_command__=_command, __builtins__=builtins)
    sys.modules['__main__'] = main
    sys.path[0] = os.getcwd()
    sys.argv[:] = ['']
    sys.stdout, sys.stderr = _Said('stdout', sys.stdout), _Said('stderr', sys.stderr)
    builtins.input = _ask
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    _send(e='ready', version='%d.%d' % sys.version_info[:2])
    for line in _in:
        ask = json.loads(line)
        if 'code' not in ask:
            continue
        fine, _said = False, 0
        try:
            signal.signal(signal.SIGINT, signal.default_int_handler)
            fine = _run(ask['number'], ask['code'], main.__dict__)
        except KeyboardInterrupt:
            pass
        finally:
            signal.signal(signal.SIGINT, signal.SIG_IGN)
        _send(e='done', cell=ask['cell'], fine=fine)
    _idle.wait(2)


if __name__ == '__main__':
    import tinker_notebook
    tinker_notebook.main()
