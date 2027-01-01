# Runs the tests of a practice problem against the person's own file. Each result is one line of JSON after a token only Tinker knows.
import io
import json
import os
import sys
import traceback
import types

ask = json.loads(sys.stdin.read())
out = os.fdopen(os.dup(1), 'w', encoding='utf-8')


class Said(io.TextIOBase):
    """Catches what the program prints, up to a limit."""
    text = ''

    def writable(self):
        return True

    def write(self, s):
        if len(self.text) < 2000:
            self.text += str(s)
        return len(s)


def tell(**what):
    out.write('\n' + ask['token'] + json.dumps(what) + '\n')
    out.flush()


def plain(v):
    if v is None or isinstance(v, (bool, str)):
        return v
    if isinstance(v, (int, float)) or type(v).__module__ == 'numpy' and hasattr(v, 'item') and getattr(v, 'ndim', 0) == 0:
        v = v.item() if hasattr(v, 'item') else v
        if v != v or v in (float('inf'), float('-inf')):
            raise TypeError
        return v
    if isinstance(v, (list, tuple)):
        return [plain(x) for x in v]
    if isinstance(v, dict) and all(isinstance(k, str) for k in v):
        return {k: plain(x) for k, x in v.items()}
    raise TypeError


def trouble(e):
    path, line = os.path.realpath(ask['path']), None
    if isinstance(e, SyntaxError) and e.filename and os.path.realpath(e.filename) == path:
        line = e.lineno
    for f in traceback.extract_tb(e.__traceback__):
        if os.path.realpath(f.filename) == path:
            line = f.lineno
    return {'error': type(e).__name__, 'text': str(e)[:300], 'line': line}


sys.stdin = io.StringIO('')
sys.stdout = said = Said()
sys.stderr = Said()
sys.path[0] = os.path.dirname(ask['path'])
sys.argv = [ask['path']]
main = types.ModuleType('practice_file')
main.__file__ = ask['path']
sys.modules['practice_file'] = main
try:
    with open(ask['path'], 'rb') as f:
        code = compile(f.read(), ask['path'], 'exec')
    exec(code, main.__dict__)
except BaseException as e:
    tell(load=True, **trouble(e))
    sys.exit()
tell(ready=True)
for i, t in enumerate(ask['tests']):
    said.text = ''
    try:
        space = dict(main.__dict__)
        for line in t['before']:
            exec(line, space)
        got = eval(t['call'], space)
        try:
            answer = {'value': plain(got)}
        except (TypeError, RecursionError):
            answer = {'other': repr(got)[:300], 'type': type(got).__name__}
        tell(i=i, said=said.text[:400], **answer)
    except BaseException as e:
        tell(i=i, said=said.text[:400], **trouble(e))
out.flush()
os._exit(0)
